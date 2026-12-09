"""Authentication use cases: login, refresh-token rotation, logout, change-password. Commits its own work."""
from __future__ import annotations

import uuid
from datetime import timedelta

from fastapi import HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.cors import is_allowed_origin
from ..models import Tenant, LmsUser, RefreshToken
from ..repositories import branding as brands_repo, auth_tokens, users as user_repo
from ..core.utils import utcnow
from ..core.constants import NO_STORE
from ..core.enums import AuditOutcome
from ..schemas.auth import ChangePasswordIn, LoginIn, LoginOut, MeOut, TenantOut, TokenOut
from ..schemas.calendar import TimeZoneIn
from ..core.security import (
    ALL_ROLES, REFRESH_COOKIE, AuthContext, clear_content_cookies, clear_refresh_cookie, create_access_token,
    hash_password, hash_refresh_token, new_refresh_token, policy_error, set_refresh_cookie, verify_password,
)
from . import audit, pii, time_zones

REUSE_GRACE_SECONDS = 10  # two near-simultaneous refreshes (double effect) must not look like token theft


def require_trusted_origin(db: Session, request: Request) -> None:
    """Browsers send `Origin` on cross-site and same-site POSTs. When KANVAS_CORS_ORIGINS is configured, a request
    from any origin that is neither listed there nor the tenant's own domain (e.g. third-party SCORM content running
    on the API origin) may not use the cookie flows."""
    origin = request.headers.get("origin")
    if origin and get_settings().cors_origins and not is_allowed_origin(origin, db):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Origin not allowed")


def me_payload(ctx: AuthContext) -> MeOut:
    return MeOut(
        id=ctx.user.id, employee_code=ctx.user.employee_code, name=ctx.user.name, role=ctx.role_code, role_name=ctx.role_name,
        tenant=TenantOut(
            id=ctx.tenant_id, code=ctx.tenant_code, name=ctx.tenant_name, enable_hr_policies=ctx.enable_hr_policies,
            time_zone=time_zones.organisation_zone_name(),
        ),
        privileges=sorted(ctx.privileges),
        time_zone=ctx.user.time_zone if ctx.user.time_zone and time_zones.is_valid(ctx.user.time_zone) else None,
    )


def set_time_zone(ctx: AuthContext, request: Request, body: TimeZoneIn) -> MeOut:
    """The zone the user sees times in (calendar, notifications); empty = back to the organisation's."""
    name = (body.time_zone or "").strip() or None
    if name is not None and not time_zones.is_valid(name):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            [{"loc": ["body", "timeZone"], "msg": "Choose a time zone from the list", "type": "value_error"}],
        )
    if name != ctx.user.time_zone:
        old = ctx.user.time_zone
        ctx.user.time_zone, ctx.user.updated_by = name, ctx.user_id
        audit.record(
            ctx.db, request, action="time_zone_changed", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
            actor_role=ctx.role_code, entity_type="user", entity_id=ctx.user_id, details={"from": old, "to": name},
        )
        ctx.db.commit()
    return me_payload(ctx)


def login_identifier(user: LmsUser) -> str:
    """What identifies the user at login when we no longer know what was typed (token refresh)."""
    return user.employee_code or user.email or str(user.id)


def revoke_user_tokens(db: Session, tenant_id: int, user_id: int) -> None:
    """Revokes every live refresh token of the user (caller commits)."""
    auth_tokens.revoke_user_tokens(db, tenant_id, user_id, utcnow())


def _issue_refresh(db: Session, user: LmsUser, family_id: uuid.UUID, response: Response) -> None:
    plain, digest = new_refresh_token()
    minutes = get_settings().lms_refresh_token_days * 1440  # KANVAS_LMS_REFRESH_TOKEN_DAYS
    auth_tokens.add(
        db,
        RefreshToken(
            tenant_id=user.tenant_id, user_id=user.id, family_id=family_id, token_hash=digest,
            expires_at=utcnow() + timedelta(minutes=minutes), created_by=user.id,
        ),
    )
    set_refresh_cookie(response, plain, minutes * 60)


def the_tenant(db: Session) -> Tenant:
    """The application's one tenant."""
    found = brands_repo.current(db)
    if found is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The application is not set up yet.", headers=NO_STORE)
    return found[0]


def login(db: Session, request: Request, response: Response, body: LoginIn) -> LoginOut:
    require_trusted_origin(db, request)
    tenant = the_tenant(db)
    s = get_settings()
    now = utcnow()
    # An identifier with "@" is an email (employee codes never contain one), otherwise an employee code. Both are
    # looked up in the application's one tenant.
    ident = body.identifier.strip()
    by_email = "@" in ident
    if by_email:
        ident = pii.normalize_email(ident)
        user = user_repo.by_email(db, tenant.id, ident)
    else:
        user = user_repo.by_employee_code(db, tenant.id, ident)

    if user is None:
        audit.record(
            db, request, action="login", tenant_id=tenant.id, actor_user_id=None, outcome=AuditOutcome.FAILURE,
            details={"loginBy": "email" if by_email else "employeeCode", "reason": "not_found"},
        )
        db.commit()
        message = "Email does not exist." if by_email else "Employee details not found."
        raise HTTPException(status.HTTP_404_NOT_FOUND, message, headers=NO_STORE)

    if user.locked_until and user.locked_until > now:
        raise HTTPException(status.HTTP_423_LOCKED, "Account temporarily locked after too many failed attempts", headers=NO_STORE)

    if not verify_password(body.password, user.password_hash):
        user.failed_attempts += 1
        if user.failed_attempts >= s.lms_max_login_attempts:
            user.locked_until = now + timedelta(minutes=s.lms_lockout_minutes)
            user.failed_attempts = 0
        audit.record(
            db, request, action="login", tenant_id=user.tenant_id, actor_user_id=user.id,
            outcome=AuditOutcome.FAILURE,
            details={"loginBy": "email"} if by_email else {"employeeCode": ident[:60]},  # never the plain email
        )
        db.commit()
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, "Incorrect employee ID / email or password", headers=NO_STORE
        )

    loaded = user_repo.load_active_user(db, user.id, tenant.id)
    if loaded is not None and loaded[2].code not in ALL_ROLES:  # only the six roles may sign in
        loaded = None
    if loaded is None:  # inactive account, inactive tenant, inactive or unknown role (credentials were correct)
        audit.record(db, request, action="login", tenant_id=user.tenant_id, actor_user_id=user.id, outcome=AuditOutcome.DENIED)
        db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account or tenant is inactive")
    user, tenant, role = loaded

    user.failed_attempts = 0
    user.locked_until = None
    user.last_login = now
    _issue_refresh(db, user, uuid.uuid4(), response)
    audit.record(db, request, action="login", tenant_id=user.tenant_id, actor_user_id=user.id, actor_role=role.code)
    db.commit()

    ctx = AuthContext(
        user=user, tenant_id=user.tenant_id, tenant_code=tenant.code, tenant_name=tenant.name,
        role_id=role.id, role_code=role.code, claims={}, db=db, enable_hr_policies=tenant.enable_hr_policies,
    )
    token, ttl = create_access_token(user.id, role.code, user.token_epoch, ident)
    response.headers["Cache-Control"] = "no-store"
    return LoginOut(access_token=token, expires_in=ttl, user=me_payload(ctx))


def refresh(db: Session, request: Request, response: Response, client_header: str | None) -> TokenOut:
    """Rotates the refresh cookie. A token that was already used (outside a short grace window) revokes its whole family."""
    require_trusted_origin(db, request)
    if client_header != "web":  # custom header => cross-site forms cannot trigger it
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Missing X-LMS-Client header")
    plain = request.cookies.get(REFRESH_COOKIE)
    if not plain:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "No session")
    now = utcnow()
    tok = auth_tokens.by_hash(db, hash_refresh_token(plain), lock=True)
    if tok is None:
        clear_refresh_cookie(response)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session")
    if tok.revoked_at is not None or tok.expires_at <= now:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    if tok.used_at is not None:
        if (now - tok.used_at).total_seconds() <= REUSE_GRACE_SECONDS:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Refresh already in progress")
        auth_tokens.revoke_family(db, tok.family_id, now)
        audit.record(
            db, request, action="refresh_reuse_detected", tenant_id=tok.tenant_id, actor_user_id=tok.user_id,
            outcome=AuditOutcome.DENIED,
        )
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session revoked")

    loaded = user_repo.load_active_user(db, tok.user_id, tok.tenant_id)
    if loaded is None or loaded[2].code not in ALL_ROLES:
        auth_tokens.revoke_family(db, tok.family_id, now)
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    user, _tenant, role = loaded
    tok.used_at = now
    _issue_refresh(db, user, tok.family_id, response)
    db.commit()
    access, ttl = create_access_token(user.id, role.code, user.token_epoch, login_identifier(user))
    response.headers["Cache-Control"] = "no-store"
    return TokenOut(access_token=access, expires_in=ttl)


def logout(db: Session, request: Request) -> Response:
    """Revokes the refresh family of the presented cookie and clears it. (An access token stays valid until it
    expires, at most KANVAS_LMS_ACCESS_TOKEN_MINUTES, unless the user's token_epoch is bumped.)"""
    plain = request.cookies.get(REFRESH_COOKIE)
    if plain:
        tok = auth_tokens.by_hash(db, hash_refresh_token(plain))
        if tok is not None:
            auth_tokens.revoke_family(db, tok.family_id, utcnow())
            audit.record(db, request, action="logout", tenant_id=tok.tenant_id, actor_user_id=tok.user_id)
            db.commit()
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_refresh_cookie(resp)
    clear_content_cookies(resp)
    return resp


def change_password(ctx: AuthContext, request: Request, body: ChangePasswordIn) -> Response:
    db = ctx.db
    if not verify_password(body.current_password, ctx.user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    problem = policy_error(body.new_password)
    if problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, problem)
    if body.new_password == body.current_password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "New password must differ from the current one")
    ctx.user.password_hash = hash_password(body.new_password)
    ctx.user.token_epoch += 1  # every access token and refresh token of this user stops working
    ctx.user.updated_by = ctx.user_id
    revoke_user_tokens(db, ctx.tenant_id, ctx.user_id)
    audit.record(
        db, request, action="password_changed", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="user", entity_id=ctx.user_id,
    )
    db.commit()
    resp = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_refresh_cookie(resp)
    return resp
