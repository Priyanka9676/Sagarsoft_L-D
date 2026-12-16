"""Security: tokens, passwords, cookies, effective privileges and the request authentication dependencies.

Sections, in order: the access token (the one JWT) and the opaque refresh token, bcrypt password hashing and policy,
the refresh and SCORM player cookies, roles and effective privileges, and `current_user` / `require_privilege`, which
re-check the user against the database on every request.
"""
from __future__ import annotations

import hashlib
import re
import secrets
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from ..models import LmsUser
from ..repositories import roles as role_repo
from ..repositories.users import load_active_user
from .enums import RoleCode
from .config import get_settings
from .database import ACTOR_KEY, get_db


# ---- Tokens --------------------------------------------------------------------------------------------------------
# One JWT: the access token. It is sent as `Authorization: Bearer` by the web app and, for the SCORM player (an iframe,
# which cannot send that header), as the HttpOnly content cookie. Algorithm pinned; iss/aud/exp/sub validated on decode.
# The refresh token is not a JWT: an opaque random value kept hashed in lms.refresh_tokens.

ACCESS_REQUIRED = ["sub", "uid", "role", "ep", "iat", "exp", "jti", "iss", "aud"]


class TokenError(Exception):
    """Any problem with a token (malformed, bad signature, expired, wrong issuer/audience, missing claims)."""


def create_access_token(user_id: int, role: str, epoch: int, login_id: str) -> tuple[str, int]:
    """`sub` is what the user logged in with (employee code or email); `uid` is the user's primary key and the only
    claim the rest of the app uses to find the user."""
    s = get_settings()
    now = datetime.now(timezone.utc)
    ttl = s.lms_access_token_minutes * 60
    token = jwt.encode(
        {
            "sub": login_id, "uid": user_id, "role": role, "ep": epoch, "iat": now,
            "exp": now + timedelta(seconds=ttl), "jti": uuid.uuid4().hex, "iss": s.lms_jwt_issuer, "aud": s.lms_jwt_audience,
        },
        s.lms_jwt_secret,
        algorithm=s.lms_jwt_algorithm,
    )
    return token, ttl


def decode_access_token(token: str) -> dict:
    s = get_settings()
    try:
        claims = jwt.decode(
            token, s.lms_jwt_secret, algorithms=[s.lms_jwt_algorithm], issuer=s.lms_jwt_issuer, audience=s.lms_jwt_audience,
            options={"require": ACCESS_REQUIRED},
        )
        claims["uid"] = int(claims["uid"])
        claims["ep"] = int(claims["ep"])
    except (jwt.PyJWTError, ValueError, TypeError) as exc:
        raise TokenError(str(exc)) from exc
    return claims


def remaining_seconds(claims: dict) -> int:
    """Seconds until a decoded token expires."""
    return int(claims["exp"] - datetime.now(timezone.utc).timestamp())


# ------------------------------------------------------------------ refresh tokens (opaque, stored hashed)
def new_refresh_token() -> tuple[str, str]:
    """(plain value for the cookie, sha256 hex digest stored in lms.refresh_tokens)."""
    plain = secrets.token_urlsafe(48)
    return plain, hash_refresh_token(plain)


def hash_refresh_token(plain: str) -> str:
    return hashlib.sha256(plain.encode()).hexdigest()


# ---- Passwords -----------------------------------------------------------------------------------------------------
# bcrypt hashing, timing equalisation and the password policy.

_TEMP_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#"
# Verified against when the account does not exist, so response time does not reveal valid employee codes.
_DUMMY_HASH = bcrypt.hashpw(b"dummy-password-for-timing", bcrypt.gensalt(get_settings().bcrypt_rounds)).decode()

MIN_LENGTH = 10
MAX_BYTES = 72  # bcrypt limit


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(get_settings().bcrypt_rounds)).decode()


def verify_password(password: str, password_hash: str | None) -> bool:
    """Always performs one bcrypt comparison (against a dummy hash for unknown accounts)."""
    try:
        ok = bcrypt.checkpw(password.encode(), (password_hash or _DUMMY_HASH).encode())
    except ValueError:  # e.g. longer than bcrypt's 72 bytes
        return False
    return ok and password_hash is not None


def policy_error(password: str) -> str | None:
    """None when the password is acceptable, else a message that is safe to show."""
    if len(password) < MIN_LENGTH:
        return f"Password must be at least {MIN_LENGTH} characters"
    if len(password.encode()) > MAX_BYTES:
        return f"Password must be at most {MAX_BYTES} bytes"
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Password must contain a letter and a digit"
    return None


def generate_temp_password(length: int = 12) -> str:
    while True:
        pw = "".join(secrets.choice(_TEMP_CHARS) for _ in range(length))
        if policy_error(pw) is None and re.search(r"[a-z]", pw) and re.search(r"[A-Z]", pw):
            return pw


# ---- Cookies -------------------------------------------------------------------------------------------------------
# The HttpOnly refresh cookie (path /lms/auth) and the two SCORM player cookies (path /lms/content): the access token
# itself, and which launch the player is showing (enrolment and package; not a credential, everything in it is
# re-checked against the database on each request).

REFRESH_COOKIE = "lms_refresh"
REFRESH_PATH = "/lms/auth"
CONTENT_TOKEN_COOKIE = "lms_access"
LAUNCH_COOKIE = "lms_launch"
LAUNCH_PATH = "/lms/content"


def _cookie_attrs(setting: str | None, secure_setting: bool, default: str) -> tuple[str, bool]:
    """(samesite, secure) for a cookie. Browsers reject SameSite=None without Secure,
    so None always forces Secure (Chrome/Firefox still accept it on http://localhost)."""
    samesite = (setting or default).lower()
    if samesite not in ("strict", "lax", "none"):
        samesite = default
    return samesite, secure_setting or samesite == "none"


def _refresh_attrs(s) -> tuple[str, bool]:
    return _cookie_attrs(s.lms_refresh_cookie_samesite, s.lms_cookie_secure, "none")


def _launch_attrs(s) -> tuple[str, bool]:
    """The SCORM player is an iframe of the API origin inside the SPA, so on the web app's own domain the launch cookie is
    third-party: a Strict one is neither stored from the launch response nor sent with the player request."""
    return _cookie_attrs(s.lms_launch_cookie_samesite, s.lms_cookie_secure, "none")


def set_refresh_cookie(response: Response, value: str, max_age: int) -> None:
    samesite, secure = _refresh_attrs(get_settings())
    response.set_cookie(
        REFRESH_COOKIE, value, max_age=max_age, path=REFRESH_PATH, httponly=True,
        secure=secure, samesite=samesite,
    )


def clear_refresh_cookie(response: Response) -> None:
    samesite, secure = _refresh_attrs(get_settings())
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_PATH, httponly=True, secure=secure, samesite=samesite)


def set_launch_cookie(response: Response, value: str, max_age: int) -> None:
    samesite, secure = _launch_attrs(get_settings())
    response.set_cookie(LAUNCH_COOKIE, value, max_age=max_age, path=LAUNCH_PATH, httponly=True, secure=secure, samesite=samesite)


def set_content_token_cookie(response: Response, token: str, max_age: int) -> None:
    """The access token for the SCORM player's requests (path /lms/content only)."""
    samesite, secure = _launch_attrs(get_settings())
    response.set_cookie(
        CONTENT_TOKEN_COOKIE, token, max_age=max_age, path=LAUNCH_PATH, httponly=True, secure=secure, samesite=samesite
    )


def clear_content_cookies(response: Response) -> None:
    samesite, secure = _launch_attrs(get_settings())
    for name in (CONTENT_TOKEN_COOKIE, LAUNCH_COOKIE):
        response.delete_cookie(name, path=LAUNCH_PATH, httponly=True, secure=secure, samesite=samesite)


# ---- Roles and privileges ------------------------------------------------------------------------------------------
# Six roles (RoleCode) may sign in. What each role may do is a set of privileges kept in the database and edited on the
# Admin Panel's Roles & Privileges page: the default rows (role_privileges.is_default) overlaid by the saved rows
# (is_active true grants, false revokes). Routes are guarded by privilege (require_privilege), never by role name.

ALL_ROLES = (
    RoleCode.SUPER_ADMIN, RoleCode.ADMIN, RoleCode.L_AND_D, RoleCode.HR, RoleCode.MANAGER, RoleCode.EMPLOYEE,
)
ROLE_NAMES = {
    RoleCode.SUPER_ADMIN: "Super Admin", RoleCode.ADMIN: "Admin", RoleCode.L_AND_D: "L&D", RoleCode.HR: "HR",
    RoleCode.MANAGER: "Manager", RoleCode.EMPLOYEE: "Employee",
}


ORGANIZATION_REPORTS = "report.organization.view"  # without it every report shows only the caller's direct reports
COURSE_APPROVE = "course.approve"  # approve or reject courses; a course made without it waits for approval
REQUEST_CREATE = "enrollment.request"  # ask to be enrolled in a course
REQUEST_APPROVE = "enrollment.request.approve"  # decide the requests of one's direct reports

# Screens that got a privilege of their own, and the older ones that used to open each (the same pairs as
# sql_change_scripts/10-12-2026/screen_privileges.sql). A database that has not had that script yet has no such
# privilege, so whoever holds an older one keeps the screen. Once the privilege exists, only the database decides.
SPLIT_FROM = {
    "training_history.view": {"learning.view"},
    "calendar.view": {"learning.view", "calendar.manage"},
    "course_catalog.view": {"learning.view", "content.view"},
    "course_category.manage": {"settings.manage"},
    "audit_log.view": {"settings.manage"},
}


def with_split_screens(db: Session, granted: set[str]) -> set[str]:
    wanted = {new for new, old in SPLIT_FROM.items() if new not in granted and granted & old}
    return granted | (wanted - role_repo.existing_codes(db, wanted)) if wanted else granted


def overlay(rows: list[tuple[str, bool, bool]]) -> set[str]:
    """rows = (privilege_code, is_default, is_active): the defaults, then the saved changes on top."""
    granted: set[str] = set()
    for code, is_default, active in rows:
        if is_default and active:
            granted.add(code)
    for code, is_default, active in rows:
        if not is_default:
            (granted.add if active else granted.discard)(code)
    return granted


def effective_privileges(db: Session, role_id: int) -> set[str]:
    return overlay(role_repo.privilege_rows(db, role_id))


def effective_privileges_all_roles(db: Session) -> dict[int, set[str]]:
    """One query for every role: {role_id: {privilege codes}}."""
    per_role: dict[int, list[tuple[str, bool, bool]]] = defaultdict(list)
    for role_id, code, d, a in role_repo.privilege_rows_all_roles(db):
        per_role[role_id].append((code, d, a))
    return {rid: overlay(r) for rid, r in per_role.items()}


# ---- Request authentication (FastAPI dependencies) -----------------------------------------------------------------
# `current_user` validates the bearer token and then re-checks, on EVERY request, against the database: the user exists
# and is active, `ep` equals `token_epoch` and the role is active. `require_privilege(...)`
# guards a route by privilege.

_bearer = HTTPBearer(auto_error=False)
_UNAUTH = {"WWW-Authenticate": "Bearer"}
_FORBIDDEN = "You do not have permission to perform this action"


@dataclass
class AuthContext:
    user: LmsUser
    role_id: int
    role_code: str
    claims: dict
    db: Session = field(repr=False)
    _privileges: set[str] | None = field(default=None, repr=False)

    @property
    def user_id(self) -> int:
        return self.user.id

    @property
    def role_name(self) -> str:
        return ROLE_NAMES.get(self.role_code, self.role_code)

    @property
    def privileges(self) -> set[str]:
        """Effective privileges of the user's role (one query, cached for this request)."""
        if self._privileges is None:
            self._privileges = with_split_screens(self.db, effective_privileges(self.db, self.role_id))
        return self._privileges

    @property
    def org_name(self) -> str:
        """The organisation's name (the brand's display name), for exports and e-mails."""
        from ..services.branding import organization_name  # a function-level import: services import this module
        return organization_name(self.db)

    def has(self, code: str) -> bool:
        return code in self.privileges

    @property
    def team_of(self) -> int | None:
        """Whose direct reports the caller's reports are limited to; None: the whole organisation."""
        return None if self.has(ORGANIZATION_REPORTS) else self.user_id


def user_from_token(db: Session, token: str | None) -> tuple[dict, LmsUser, object] | None:
    """(claims, user, role) when `token` is a valid access token of a user who is still active with the same
    token epoch (a password change or sign-out everywhere ends every token); None otherwise."""
    if not token:
        return None
    try:
        claims = decode_access_token(token)
    except TokenError:
        return None
    loaded = load_active_user(db, claims["uid"])
    if loaded is None or loaded[0].token_epoch != claims["ep"]:
        return None
    return (claims, *loaded)


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> AuthContext:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers=_UNAUTH)
    found = user_from_token(db, creds.credentials)
    if found is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", headers=_UNAUTH)
    claims, user, role = found
    db.info[ACTOR_KEY] = user.id  # created_by / modified_by of every row this request writes
    return AuthContext(user=user, role_id=role.id, role_code=role.code, claims=claims, db=db)


def require_privilege(*codes: str, any_of: bool = False, role: str | tuple[str, ...] | None = None):
    """Dependency factory. All `codes` are required, or at least one when `any_of=True`; `role` (one code, or several)
    also limits the route to those roles (403 otherwise)."""
    roles = (role,) if isinstance(role, str) else role

    def dep(ctx: AuthContext = Depends(current_user)) -> AuthContext:
        ok = any(ctx.has(c) for c in codes) if any_of else all(ctx.has(c) for c in codes)
        if not ok or (roles is not None and ctx.role_code not in roles):
            raise HTTPException(status.HTTP_403_FORBIDDEN, _FORBIDDEN)
        return ctx

    return dep


def require_any_privilege(*codes: str):
    return require_privilege(*codes, any_of=True)
