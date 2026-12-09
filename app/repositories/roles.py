"""lms.roles / privileges / role_privileges queries."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.constants import LOCK_ROLES, POLICY_MODULE
from ..models import Privilege, Role, RolePrivilege


def lock_tenant_roles(db: Session, tenant_id: int) -> None:
    db.execute(select(func.pg_advisory_xact_lock(LOCK_ROLES, tenant_id)))


def active_roles(db: Session) -> list[Role]:
    return list(db.scalars(select(Role).where(Role.is_active.is_(True)).order_by(Role.id)))


def active_role(db: Session, role_id: int) -> Role | None:
    return db.scalars(select(Role).where(Role.id == role_id, Role.is_active.is_(True))).first()


def _available(policies: bool) -> list:
    """The conditions of a privilege a tenant can have: active, and the policy module only when `policies`."""
    conditions = [Privilege.is_active.is_(True)]
    if not policies:
        conditions.append(Privilege.module != POLICY_MODULE)
    return conditions


def active_privileges(db: Session, *, policies: bool = False) -> list[Privilege]:
    return list(db.scalars(select(Privilege).where(*_available(policies)).order_by(Privilege.module, Privilege.id)))


def privilege_catalog(db: Session, *, policies: bool = False) -> dict[str, int]:
    """code -> id of every privilege the tenant can have."""
    return {p.code: p.id for p in db.scalars(select(Privilege).where(*_available(policies)))}


def default_state(db: Session, role_id: int) -> dict[int, bool]:
    """privilege_id -> is_active of the role's default (tenant_id IS NULL) rows."""
    return {
        pid: active
        for pid, active in db.execute(
            select(RolePrivilege.privilege_id, RolePrivilege.is_active).where(
                RolePrivilege.role_id == role_id, RolePrivilege.tenant_id.is_(None)
            )
        )
    }


def tenant_overrides(db: Session, role_id: int, tenant_id: int) -> dict[int, RolePrivilege]:
    return {
        r.privilege_id: r
        for r in db.scalars(select(RolePrivilege).where(RolePrivilege.role_id == role_id, RolePrivilege.tenant_id == tenant_id))
    }


def privilege_rows(db: Session, tenant_id: int, role_id: int, *, policies: bool = False) -> list[tuple[str, int | None, bool]]:
    """(privilege code, tenant_id or None, is_active) of one role: platform defaults plus the tenant's overrides."""
    rows = db.execute(
        select(Privilege.code, RolePrivilege.tenant_id, RolePrivilege.is_active)
        .join(RolePrivilege, RolePrivilege.privilege_id == Privilege.id)
        .where(
            RolePrivilege.role_id == role_id,
            (RolePrivilege.tenant_id.is_(None)) | (RolePrivilege.tenant_id == tenant_id),
            *_available(policies),
        )
    ).all()
    return [(c, t, a) for c, t, a in rows]


def privilege_rows_all_roles(db: Session, tenant_id: int, *, policies: bool = False) -> list[tuple[int, str, int | None, bool]]:
    """(role_id, privilege code, tenant_id or None, is_active) for every role, in one query."""
    rows = db.execute(
        select(RolePrivilege.role_id, Privilege.code, RolePrivilege.tenant_id, RolePrivilege.is_active)
        .join(Privilege, RolePrivilege.privilege_id == Privilege.id)
        .where((RolePrivilege.tenant_id.is_(None)) | (RolePrivilege.tenant_id == tenant_id), *_available(policies))
    ).all()
    return [(rid, c, t, a) for rid, c, t, a in rows]


def add_override(db: Session, row: RolePrivilege) -> None:
    db.add(row)
