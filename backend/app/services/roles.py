"""Roles & Privileges (Admin Panel). A change writes *saved rows* (role_privileges.is_default false) and never touches
the default rows. Commits its own work."""
from __future__ import annotations

from fastapi import HTTPException, Request, status

from ..core.constants import ADMIN, SUPER_ADMIN
from ..core.security import AuthContext, effective_privileges, effective_privileges_all_roles
from ..models import Role, RolePrivilege
from ..repositories import roles as repo
from ..schemas.admin import PrivilegeOut, RoleOut, RolePrivilegesIn
from . import audit
from .account_rank import require_may_manage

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
    eff = effective_privileges_all_roles(ctx.db)
    return [_role_out(r, eff.get(r.id, set())) for r in repo.active_roles(ctx.db)]


def list_privileges(ctx: AuthContext) -> list[PrivilegeOut]:
    return [
        PrivilegeOut(id=p.id, code=p.code, name=p.name, module=p.module, description=p.description)
        for p in repo.active_privileges(ctx.db)
    ]


def _apply(ctx: AuthContext, role: Role, desired: set[str] | None) -> set[str]:
    """Make the effective set for `role` equal `desired` (None = back to the defaults). Only saved rows are written."""
    db = ctx.db
    # Only active privileges: a switched-off one is never written as a saved row.
    catalog = repo.privilege_catalog(db)
    defaults = repo.default_state(db, role.id)
    overrides = repo.saved_changes(db, role.id)
    for code, pid in catalog.items():
        default_on = defaults.get(pid, False)
        want = default_on if desired is None else code in desired
        row = overrides.get(pid)
        if row is not None:
            if row.is_active != want:
                row.is_active, row.modified_by = want, ctx.user_id
        elif want != default_on:
            repo.add_override(
                db,
                RolePrivilege(
                    role_id=role.id, privilege_id=pid, is_active=want, is_default=False,
                    created_by=ctx.user_id, modified_by=ctx.user_id,
                ),
            )
    db.flush()
    return effective_privileges(db, role.id)


def _record(ctx: AuthContext, request: Request, action: str, role: Role, before: set[str], after: set[str]) -> None:
    audit.record(
        ctx.db, request, action=action, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="role", entity_id=role.id,
        details={"role": role.code, "added": sorted(after - before), "removed": sorted(before - after)},
    )


def _require_own(ctx: AuthContext, added: set[str]) -> None:
    """Nobody hands out what they do not have, so editing roles cannot widen the editor's own access."""
    if added - ctx.privileges:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only grant permissions that you have yourself")


def set_role_privileges(ctx: AuthContext, request: Request, role_id: int, body: RolePrivilegesIn) -> RoleOut:
    db = ctx.db
    role = _role_or_404(ctx, role_id)
    require_may_manage(ctx.role_code, role.code)
    desired = set(body.privileges)
    unknown = sorted(desired - set(repo.privilege_catalog(db)))
    if unknown:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            [{"loc": ["body", "privileges"], "msg": f"Unknown privilege: {c}"} for c in unknown],
        )
    if role.code in PROTECTED_ROLES and not PROTECTED_ADMIN_PRIVILEGES <= desired:
        raise HTTPException(status.HTTP_409_CONFLICT, "The admin and Super Admin roles must keep role.manage and user.manage")
    repo.lock_roles(db)
    before = effective_privileges(db, role.id)
    _require_own(ctx, desired - before)
    after = _apply(ctx, role, desired)
    _record(ctx, request, "role_privileges_updated", role, before, after)
    db.commit()
    return _role_out(role, after)


def reset_role_privileges(ctx: AuthContext, request: Request, role_id: int) -> RoleOut:
    db = ctx.db
    role = _role_or_404(ctx, role_id)
    require_may_manage(ctx.role_code, role.code)
    repo.lock_roles(db)
    before = effective_privileges(db, role.id)
    after = _apply(ctx, role, None)
    if (after - before) - ctx.privileges:
        db.rollback()
        _require_own(ctx, after - before)
    if role.code in PROTECTED_ROLES and not PROTECTED_ADMIN_PRIVILEGES <= after:  # a misconfigured default must not lock admins out
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "The admin and Super Admin roles must keep role.manage and user.manage")
    _record(ctx, request, "role_privileges_reset", role, before, after)
    db.commit()
    return _role_out(role, after)
