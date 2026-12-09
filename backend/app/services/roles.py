"""Roles & Privileges (Admin Panel). A change writes *override rows* (role_privileges.tenant_id = the caller's tenant)
and never touches the default rows. Commits its own work."""
from __future__ import annotations

from fastapi import HTTPException, Request, status

from ..core.constants import ADMIN, SUPER_ADMIN
from ..core.security import AuthContext, effective_privileges, effective_privileges_all_roles
from ..models import Role, RolePrivilege
from ..repositories import roles as repo
from ..schemas.admin import PrivilegeOut, RoleOut, RolePrivilegesIn
from . import audit

PROTECTED_ADMIN_PRIVILEGES = frozenset({"role.manage", "user.manage"})
PROTECTED_ROLES = frozenset({ADMIN, SUPER_ADMIN})


def _role_out(role: Role, privs: set[str]) -> RoleOut:
    return RoleOut(id=role.id, code=role.code, name=role.name, privileges=sorted(privs))


def _role_or_404(ctx: AuthContext, role_id: int) -> Role:
    role = repo.active_role(ctx.db, role_id)
    if role is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Role not found")
    return role


def list_roles(ctx: AuthContext) -> list[RoleOut]:
    eff = effective_privileges_all_roles(ctx.db, ctx.tenant_id, policies=ctx.enable_hr_policies)
    return [_role_out(r, eff.get(r.id, set())) for r in repo.active_roles(ctx.db)]


def list_privileges(ctx: AuthContext) -> list[PrivilegeOut]:
    return [
        PrivilegeOut(id=p.id, code=p.code, name=p.name, module=p.module, description=p.description)
        for p in repo.active_privileges(ctx.db, policies=ctx.enable_hr_policies)
    ]


def _apply(ctx: AuthContext, role: Role, desired: set[str] | None) -> set[str]:
    """Make the tenant's effective set for `role` equal `desired` (None = back to the defaults).
    Only override rows of the caller's tenant are written."""
    db = ctx.db
    # Only what the tenant can have: a switched-off module is never written as an override.
    catalog = repo.privilege_catalog(db, policies=ctx.enable_hr_policies)
    defaults = repo.default_state(db, role.id)
    overrides = repo.tenant_overrides(db, role.id, ctx.tenant_id)
    for code, pid in catalog.items():
        default_on = defaults.get(pid, False)
        want = default_on if desired is None else code in desired
        row = overrides.get(pid)
        if row is not None:
            if row.is_active != want:
                row.is_active, row.granted_by, row.updated_by = want, ctx.user_id, ctx.user_id
        elif want != default_on:
            repo.add_override(
                db,
                RolePrivilege(
                    tenant_id=ctx.tenant_id, role_id=role.id, privilege_id=pid, is_active=want, granted_by=ctx.user_id,
                    created_by=ctx.user_id, updated_by=ctx.user_id,
                ),
            )
    db.flush()
    return effective_privileges(db, ctx.tenant_id, role.id, policies=ctx.enable_hr_policies)


def _record(ctx: AuthContext, request: Request, action: str, role: Role, before: set[str], after: set[str]) -> None:
    audit.record(
        ctx.db, request, action=action, tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="role", entity_id=role.id,
        details={"role": role.code, "added": sorted(after - before), "removed": sorted(before - after)},
    )


def set_role_privileges(ctx: AuthContext, request: Request, role_id: int, body: RolePrivilegesIn) -> RoleOut:
    db = ctx.db
    role = _role_or_404(ctx, role_id)
    desired = set(body.privileges)
    unknown = sorted(desired - set(repo.privilege_catalog(db, policies=ctx.enable_hr_policies)))
    if unknown:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            [{"loc": ["body", "privileges"], "msg": f"Unknown privilege: {c}"} for c in unknown],
        )
    if role.code in PROTECTED_ROLES and not PROTECTED_ADMIN_PRIVILEGES <= desired:
        raise HTTPException(status.HTTP_409_CONFLICT, "The admin and Super Admin roles must keep role.manage and user.manage")
    repo.lock_tenant_roles(db, ctx.tenant_id)
    before = effective_privileges(db, ctx.tenant_id, role.id, policies=ctx.enable_hr_policies)
    after = _apply(ctx, role, desired)
    _record(ctx, request, "role_privileges_updated", role, before, after)
    db.commit()
    return _role_out(role, after)


def reset_role_privileges(ctx: AuthContext, request: Request, role_id: int) -> RoleOut:
    db = ctx.db
    role = _role_or_404(ctx, role_id)
    repo.lock_tenant_roles(db, ctx.tenant_id)
    before = effective_privileges(db, ctx.tenant_id, role.id, policies=ctx.enable_hr_policies)
    after = _apply(ctx, role, None)
    if role.code in PROTECTED_ROLES and not PROTECTED_ADMIN_PRIVILEGES <= after:  # a misconfigured default must not lock admins out
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "The admin and Super Admin roles must keep role.manage and user.manage")
    _record(ctx, request, "role_privileges_reset", role, before, after)
    db.commit()
    return _role_out(role, after)
