"""User management use cases (user.manage): list, reporting-to options, create, patch, reset-password. Commits its own work."""
from __future__ import annotations

from fastapi import HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError

from ..core.constants import ADMIN, NO_STORE, REPORTING_ROLES
from ..core.utils import filter_value, utcnow
from ..models import LmsUser, Role
from ..repositories import batches as batch_repo, users as repo
from ..repositories.scope import assigned_course, tenant_user
from ..schemas.admin import (
    ReportingToOut, TempPasswordOut, UserCreatedOut, UserCreateIn, UserFilterOptionsOut, UserOut, UserPatchIn,
)
from ..schemas.common import PageParams, paged
from ..core.security import AuthContext, generate_temp_password, hash_password
from . import audit, pii
from .auth import revoke_user_tokens


def _out(u: LmsUser, role: Role, manager_name: str | None = None) -> dict:
    return {
        "id": u.id, "employee_code": u.employee_code, "name": u.name, "first_name": u.first_name,
        "middle_name": u.middle_name, "last_name": u.last_name,
        "email": u.email or pii.decrypt_email(u.email_enc),
        "role_code": role.code, "role_id": role.id, "department": u.department, "location": u.location,
        "designation": u.designation, "gender": u.gender, "manager_user_id": u.manager_user_id, "manager_name": manager_name,
        "is_active": u.is_active, "last_login": u.last_login, "created_at": u.created_at,
    }


def _manager_names(ctx: AuthContext, users) -> dict[int, str]:
    """Name of whoever each of `users` reports to, in one query for all of them (none when nobody reports to anyone)."""
    return repo.names_by_ids(ctx.db, ctx.tenant_id, {u.manager_user_id for u in users if u.manager_user_id})


def _role_by_code(ctx: AuthContext, code: str) -> Role:
    role = repo.active_role_by_code(ctx.db, code)
    if role is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown role")
    return role


def _check_manager(ctx: AuthContext, manager_id: int | None, self_id: int | None = None) -> None:
    """"Reporting to" is optional; when given it must be an active admin, HR or manager of this tenant (not the user)."""
    if manager_id is None:
        return
    manager = None if manager_id == self_id else tenant_user(ctx.db, ctx.tenant_id, manager_id, active_only=True)
    if manager is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Manager not found")
    if repo.role_by_id(ctx.db, manager.role_id).code not in REPORTING_ROLES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Reporting to must be an admin, HR or manager")


def _user_limit_reached(ctx: AuthContext) -> bool:
    limit = repo.tenant_user_limit(ctx.db, ctx.tenant_id)
    return limit > 0 and repo.count_active_users(ctx.db, ctx.tenant_id) >= limit


def filter_options(ctx: AuthContext, location: str | None) -> UserFilterOptionsOut:
    loc = filter_value(location)
    return UserFilterOptionsOut(
        locations=repo.distinct_locations(ctx.db, ctx.tenant_id),
        departments=repo.distinct_departments(ctx.db, ctx.tenant_id, loc),
    )


def list_users(ctx: AuthContext, *, q, role_code, is_active, department, location, p: PageParams, course_id: int | None = None) -> dict:
    department, location = filter_value(department), filter_value(location)
    if course_id is not None and assigned_course(ctx.db, ctx.tenant_id, course_id, active_only=False) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    rows, total = repo.list_with_roles(
        ctx.db, ctx.tenant_id, q=q, role_code=role_code, is_active=is_active, department=department,
        location=location, limit=p.page_size, offset=p.offset,
    )
    managers = _manager_names(ctx, [u for u, _ in rows])
    items = [UserOut(**_out(u, r, managers.get(u.manager_user_id))).model_dump(by_alias=True, mode="json") for u, r in rows]
    page = paged(items, total, p)
    if course_id is None:
        return page
    today = utcnow().date()
    reasons = batch_repo.assigned_user_reasons(ctx.db, ctx.tenant_id, course_id, today, [u.id for u, _ in rows])
    for item in items:
        reason, batch_name = reasons.get(item["id"], (None, None))
        item["alreadyAssigned"] = reason is not None
        item["assignedReason"] = reason
        item["assignedBatchName"] = batch_name
    page["eligibleCount"], page["assignedCount"] = repo.assignment_counts(
        ctx.db, ctx.tenant_id, course_id, today, q=q, role_code=role_code, is_active=is_active, department=department,
        location=location,
    )
    return page


def create_user(ctx: AuthContext, request: Request, body: UserCreateIn) -> Response:
    db = ctx.db
    employee_code = body.employee_code or None  # saved exactly as typed (the schema limits it to letters, digits and hyphens)
    role = _role_by_code(ctx, body.role_code.value)
    repo.lock_tenant_users(db, ctx.tenant_id)
    if _user_limit_reached(ctx):
        raise HTTPException(status.HTTP_409_CONFLICT, "The tenant's user limit has been reached")
    if employee_code and repo.employee_code_exists(db, ctx.tenant_id, employee_code):
        raise HTTPException(status.HTTP_409_CONFLICT, "Employee code already exists")
    _check_manager(ctx, body.manager_user_id)

    email = enc = h = None
    if body.email:
        email = pii.normalize_email(str(body.email))
        enc, h = pii.encrypt_email(email)
        if repo.email_in_use(db, ctx.tenant_id, email):
            raise HTTPException(status.HTTP_409_CONFLICT, "Email already in use")

    temp = generate_temp_password()
    user = LmsUser(
        tenant_id=ctx.tenant_id, employee_code=employee_code,
        name=body.name,
        first_name=body.first_name, middle_name=body.middle_name, last_name=body.last_name,
        email=email, email_enc=enc, email_hash=h,
        password_hash=hash_password(temp), role_id=role.id, department=body.department, location=body.location,
        designation=body.designation, gender=body.gender, manager_user_id=body.manager_user_id,
        created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    try:
        repo.add(db, user)
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Employee code or email already exists")
    audit.record(
        db, request, action="user_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="user", entity_id=user.id, details={"role": role.code},
    )
    db.commit()
    out = UserCreatedOut(**_out(user, role, _manager_names(ctx, [user]).get(user.manager_user_id)), temporary_password=temp)
    return Response(
        content=out.model_dump_json(by_alias=True), media_type="application/json", status_code=201, headers=NO_STORE
    )


def patch_user(ctx: AuthContext, request: Request, user_id: int, body: UserPatchIn) -> dict:
    db = ctx.db
    repo.lock_tenant_users(db, ctx.tenant_id)
    u = tenant_user(db, ctx.tenant_id, user_id, lock=True)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    sent = body.model_fields_set
    current_role = repo.role_by_id(db, u.role_id)
    new_role = _role_by_code(ctx, body.role_code.value) if "role_code" in sent and body.role_code else current_role
    new_active = body.is_active if "is_active" in sent and body.is_active is not None else u.is_active

    # guard rail: the tenant must keep at least one active admin
    was_admin_active = current_role.code == ADMIN and u.is_active
    still_admin_active = new_role.code == ADMIN and new_active
    if was_admin_active and not still_admin_active and repo.other_active_admins(db, ctx.tenant_id, u.id, current_role.id) == 0:
        raise HTTPException(status.HTTP_409_CONFLICT, "The last active admin cannot be deactivated or moved to another role")
    if "is_active" in sent and body.is_active and not u.is_active and _user_limit_reached(ctx):
        raise HTTPException(status.HTTP_409_CONFLICT, "The tenant's user limit has been reached")

    if "employee_code" in sent and body.employee_code:
        new_code = body.employee_code
        if new_code != u.employee_code:
            if repo.employee_code_exists(db, ctx.tenant_id, new_code, exclude_user_id=u.id):
                raise HTTPException(status.HTTP_409_CONFLICT, "Employee code already exists")
            u.employee_code = new_code
    if "first_name" in sent and body.first_name:
        u.first_name = body.first_name
    if "last_name" in sent and body.last_name:
        u.last_name = body.last_name
    if "middle_name" in sent:
        u.middle_name = body.middle_name
    if "name" in sent and body.name:
        u.name = body.name
    if "email" in sent:
        if body.email:
            email = pii.normalize_email(str(body.email))
            enc, h = pii.encrypt_email(email)
            if repo.email_in_use(db, ctx.tenant_id, email, exclude_user_id=u.id):
                raise HTTPException(status.HTTP_409_CONFLICT, "Email already in use")
            u.email, u.email_enc, u.email_hash = email, enc, h
        else:
            u.email = u.email_enc = u.email_hash = None
    if not (u.employee_code or u.email):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A user needs an employee code or an email")
    for field in ("department", "location", "designation", "gender"):
        if field in sent:
            setattr(u, field, getattr(body, field))
    if "manager_user_id" in sent:
        _check_manager(ctx, body.manager_user_id, u.id)
        u.manager_user_id = body.manager_user_id
    u.role_id = new_role.id
    deactivated = u.is_active and not new_active
    u.is_active = new_active
    u.updated_by = ctx.user_id
    if deactivated:
        u.token_epoch += 1
        revoke_user_tokens(db, ctx.tenant_id, u.id)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Employee code or email already exists")
    audit.record(
        db, request, action="user_updated", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="user", entity_id=u.id, details={"fields": sorted(sent), "role": new_role.code, "isActive": new_active},
    )
    db.commit()
    return _out(u, new_role, _manager_names(ctx, [u]).get(u.manager_user_id))


def reporting_to_options(ctx: AuthContext) -> list[ReportingToOut]:
    """Everyone the "Reporting to" dropdown of the add-user form offers: the tenant's active admins, HR and managers."""
    return [
        ReportingToOut(id=u.id, name=u.name, role_code=r.code, role_name=r.name)
        for u, r in repo.reporting_candidates(ctx.db, ctx.tenant_id)
    ]


def reset_password(ctx: AuthContext, request: Request, user_id: int) -> Response:
    db = ctx.db
    u = tenant_user(db, ctx.tenant_id, user_id, lock=True)
    if u is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    temp = generate_temp_password()
    u.password_hash = hash_password(temp)
    u.token_epoch += 1
    u.failed_attempts, u.locked_until, u.updated_by = 0, None, ctx.user_id
    revoke_user_tokens(db, ctx.tenant_id, u.id)
    audit.record(
        db, request, action="password_reset", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="user", entity_id=u.id,
    )
    db.commit()
    return Response(
        content=TempPasswordOut(temporary_password=temp).model_dump_json(by_alias=True), media_type="application/json",
        headers=NO_STORE,
    )
