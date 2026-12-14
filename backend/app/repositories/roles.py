"""roles / privileges / role_privileges queries."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.constants import LOCK_ROLES
from ..core.enums import ROLE_ORDER
from ..models import Privilege, Role, RolePrivilege


def lock_roles(db: Session) -> None:
    db.execute(select(func.pg_advisory_xact_lock(LOCK_ROLES)))


def active_roles(db: Session) -> list[Role]:
    roles = db.scalars(select(Role).where(Role.is_active.is_(True)).order_by(Role.id))
    return sorted(roles, key=lambda r: ROLE_ORDER.get(r.code, len(ROLE_ORDER)))  # Super Admin first, Employee last


def active_role(db: Session, role_id: int) -> Role | None:
    return db.scalars(select(Role).where(Role.id == role_id, Role.is_active.is_(True))).first()


def active_privileges(db: Session) -> list[Privilege]:
    return list(db.scalars(select(Privilege).where(Privilege.is_active.is_(True)).order_by(Privilege.module, Privilege.id)))


def privilege_catalog(db: Session) -> dict[str, int]:
    """code -> id of every active privilege."""
    return {p.code: p.id for p in db.scalars(select(Privilege).where(Privilege.is_active.is_(True)))}


def existing_codes(db: Session, codes: set[str]) -> set[str]:
    """Which of `codes` the catalog holds, switched on or not."""
    return set(db.scalars(select(Privilege.code).where(Privilege.code.in_(codes))))


def default_state(db: Session, role_id: int) -> dict[int, bool]:
    """privilege_id -> is_active of the role's default (is_default) rows."""
    return {
        pid: active
        for pid, active in db.execute(
            select(RolePrivilege.privilege_id, RolePrivilege.is_active).where(
                RolePrivilege.role_id == role_id, RolePrivilege.is_default.is_(True)
            )
        )
    }


def saved_changes(db: Session, role_id: int) -> dict[int, RolePrivilege]:
    """privilege_id -> the row of a change saved from the Admin Panel (is_default false)."""
    return {
        r.privilege_id: r
        for r in db.scalars(select(RolePrivilege).where(RolePrivilege.role_id == role_id, RolePrivilege.is_default.is_(False)))
    }


def privilege_rows(db: Session, role_id: int) -> list[tuple[str, bool, bool]]:
    """(privilege code, is_default, is_active) of one role: the defaults plus the saved changes."""
    rows = db.execute(
        select(Privilege.code, RolePrivilege.is_default, RolePrivilege.is_active)
        .join(RolePrivilege, RolePrivilege.privilege_id == Privilege.id)
        .where(RolePrivilege.role_id == role_id, Privilege.is_active.is_(True))
    ).all()
    return [(c, d, a) for c, d, a in rows]


def privilege_rows_all_roles(db: Session) -> list[tuple[int, str, bool, bool]]:
    """(role_id, privilege code, is_default, is_active) for every role, in one query."""
    rows = db.execute(
        select(RolePrivilege.role_id, Privilege.code, RolePrivilege.is_default, RolePrivilege.is_active)
        .join(Privilege, RolePrivilege.privilege_id == Privilege.id)
        .where(Privilege.is_active.is_(True))
    ).all()
    return [(rid, c, d, a) for rid, c, d, a in rows]


def add_override(db: Session, row: RolePrivilege) -> None:
    db.add(row)
