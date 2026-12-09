"""lms.users queries. No commits, no HTTP errors: services decide what a missing row means."""
from __future__ import annotations

from datetime import date

from sqlalchemy import bindparam, func, insert, select, update
from sqlalchemy.orm import Session

from ..models import Tenant, LmsUser, Role
from ..core.constants import LOCK_USERS, REPORTING_ROLES
from ..core.utils import escape_like
from .batches import assigned_users_select


def load_active_user(db: Session, user_id: int, tenant_id: int | None = None) -> tuple[LmsUser, Tenant, Role] | None:
    """The user with their tenant and role, only if the user, tenant and role are all active."""
    q = (
        select(LmsUser, Tenant, Role)
        .join(Tenant, Tenant.id == LmsUser.tenant_id)
        .join(Role, Role.id == LmsUser.role_id)
        .where(LmsUser.id == user_id, LmsUser.is_active.is_(True), Tenant.status == "Active", Role.is_active.is_(True))
    )
    if tenant_id is not None:
        q = q.where(LmsUser.tenant_id == tenant_id)
    row = db.execute(q).first()
    return (row[0], row[1], row[2]) if row else None


def lock_tenant_users(db: Session, tenant_id: int) -> None:
    """Serialises user-limit and last-admin checks of one tenant for the rest of the transaction."""
    db.execute(select(func.pg_advisory_xact_lock(LOCK_USERS, tenant_id)))


def active_role_by_code(db: Session, code: str) -> Role | None:
    return db.scalars(select(Role).where(Role.code == code, Role.is_active.is_(True))).first()


def role_by_id(db: Session, role_id: int) -> Role | None:
    return db.get(Role, role_id)


def tenant_user_limit(db: Session, tenant_id: int) -> int:
    return db.scalar(select(Tenant.user_limit).where(Tenant.id == tenant_id)) or 0


def count_active_users(db: Session, tenant_id: int) -> int:
    return db.scalar(
        select(func.count()).select_from(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True))
    ) or 0


def other_active_admins(db: Session, tenant_id: int, exclude_user_id: int, admin_role_id: int) -> int:
    return db.scalar(
        select(func.count()).select_from(LmsUser).where(
            LmsUser.tenant_id == tenant_id, LmsUser.role_id == admin_role_id, LmsUser.is_active.is_(True),
            LmsUser.id != exclude_user_id,
        )
    ) or 0


def employee_code_exists(
    db: Session, tenant_id: int, employee_code: str, *, exclude_user_id: int | None = None
) -> bool:
    """employee_code is unique within the tenant, compared exactly as stored."""
    q = select(LmsUser.id).where(LmsUser.tenant_id == tenant_id, LmsUser.employee_code == employee_code)
    if exclude_user_id is not None:
        q = q.where(LmsUser.id != exclude_user_id)
    return db.scalar(q) is not None


def email_in_use(db: Session, tenant_id: int, email: str, *, exclude_user_id: int | None = None) -> bool:
    """lms.users.email is unique within the tenant; callers pass it already normalised."""
    q = select(LmsUser.id).where(LmsUser.tenant_id == tenant_id, LmsUser.email == email)
    if exclude_user_id is not None:
        q = q.where(LmsUser.id != exclude_user_id)
    return db.scalar(q) is not None


def by_email(db: Session, tenant_id: int, email: str) -> LmsUser | None:
    """Login lookup by the plain email column (callers pass it normalised) in the tenant of the host name. At most one
    row can match: (tenant_id, email) is unique."""
    return db.scalars(select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.email == email)).first()


def by_employee_code(db: Session, tenant_id: int, employee_code: str) -> LmsUser | None:
    """(tenant_id, employee_code) is unique, so at most one row matches."""
    return db.scalars(
        select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.employee_code == employee_code)
    ).first()


def _filtered(
    stmt, tenant_id: int, *, q: str | None, role_code: str | None, is_active: bool | None,
    department: str | None, location: str | None,
):
    """The shared user filter (list, counters, batch resolution). Location / department match case-insensitively."""
    stmt = stmt.where(LmsUser.tenant_id == tenant_id)
    if q:
        like = f"%{escape_like(q.strip())}%"
        stmt = stmt.where(LmsUser.name.ilike(like, escape="\\") | LmsUser.employee_code.ilike(like, escape="\\"))
    if role_code:
        stmt = stmt.where(Role.code == role_code)
    if is_active is not None:
        stmt = stmt.where(LmsUser.is_active.is_(is_active))
    if department:
        stmt = stmt.where(func.lower(LmsUser.department) == department.strip().lower())
    if location:
        stmt = stmt.where(func.lower(LmsUser.location) == location.strip().lower())
    return stmt


def list_with_roles(
    db: Session, tenant_id: int, *, q: str | None, role_code: str | None, is_active: bool | None,
    department: str | None, location: str | None, limit: int, offset: int,
) -> tuple[list[tuple[LmsUser, Role]], int]:
    stmt = _filtered(
        select(LmsUser, Role).join(Role, Role.id == LmsUser.role_id), tenant_id, q=q, role_code=role_code,
        is_active=is_active, department=department, location=location,
    )
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    # newest first: by creation time, then by last modification time (id breaks ties so pages never overlap)
    order = (LmsUser.created_at.desc(), LmsUser.modified_at.desc(), LmsUser.id.desc())
    rows = db.execute(stmt.order_by(*order).limit(limit).offset(offset)).all()
    return [(u, r) for u, r in rows], total


def reporting_candidates(db: Session, tenant_id: int) -> list[tuple[LmsUser, Role]]:
    """The active users of the tenant a person may report to (admin, HR, manager), by name."""
    return [
        (u, r) for u, r in db.execute(
            select(LmsUser, Role).join(Role, Role.id == LmsUser.role_id)
            .where(LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True), Role.code.in_(REPORTING_ROLES))
            .order_by(func.lower(LmsUser.name), LmsUser.id)
        )
    ]


def names_by_ids(db: Session, tenant_id: int, user_ids) -> dict[int, str]:
    """{id: name} of those users of the tenant, in one query (no query at all for an empty set)."""
    if not user_ids:
        return {}
    return dict(db.execute(select(LmsUser.id, LmsUser.name).where(LmsUser.tenant_id == tenant_id, LmsUser.id.in_(list(user_ids)))).all())


def users_by_ids(db: Session, tenant_id: int, user_ids, *, active_only: bool = False) -> list[LmsUser]:
    q = select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.id.in_(list(user_ids)))
    if active_only:
        q = q.where(LmsUser.is_active.is_(True))
    return list(db.scalars(q))


def add(db: Session, user: LmsUser) -> None:
    db.add(user)


# ---- bulk (Excel upload): each function is ONE statement, however many users it covers ----
def roles_by_codes(db: Session, codes) -> dict[str, Role]:
    """The ACTIVE roles among `codes`, by code."""
    return {r.code: r for r in db.scalars(select(Role).where(Role.code.in_(list(codes)), Role.is_active.is_(True)))}


def count_active_with_role(db: Session, tenant_id: int, role_id: int) -> int:
    return db.scalar(
        select(func.count()).select_from(LmsUser).where(
            LmsUser.tenant_id == tenant_id, LmsUser.role_id == role_id, LmsUser.is_active.is_(True)
        )
    ) or 0


def users_by_employee_codes(db: Session, tenant_id: int, codes) -> list[LmsUser]:
    """The tenant's users holding any of `codes` (another tenant may hold the same code; that is not a clash)."""
    if not codes:
        return []
    return list(db.scalars(
        select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.employee_code.in_(list(codes)))
    ))


def users_by_emails(db: Session, tenant_id: int, emails) -> list[LmsUser]:
    """The tenant's users whose plain `email` is any of `emails` (already normalised)."""
    if not emails:
        return []
    return list(db.scalars(select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.email.in_(list(emails)))))


def add_many(db: Session, rows: list[dict]) -> None:
    """One executemany INSERT of new users. Core on purpose: an ORM flush sends one INSERT per user to read each new id
    back, so the number of statements would grow with the file. Every row dict has the same keys."""
    if rows:
        db.execute(insert(LmsUser.__table__), rows)


def update_many(db: Session, tenant_id: int, rows: list[dict]) -> None:
    """One executemany UPDATE of the fields an Excel upload may change. Each row has `b_id` plus the new `b_name`,
    `b_designation`, `b_location`, `b_department`, `b_gender`, `b_is_active`, `b_employee_code`,
    `b_email`, `b_email_enc`, `b_email_hash` (the current values unless one is being added), `b_updated_by` and
    `b_modified_at`.
    The tenant is part of the WHERE, so a user of another tenant can never be changed. Role and password are not touched."""
    if not rows:
        return
    t = LmsUser.__table__
    db.execute(
        update(t).where(t.c.id == bindparam("b_id"), t.c.tenant_id == tenant_id).values(
            name=bindparam("b_name"), designation=bindparam("b_designation"),
            location=bindparam("b_location"),
            department=bindparam("b_department"), gender=bindparam("b_gender"), is_active=bindparam("b_is_active"),
            employee_code=bindparam("b_employee_code"), email=bindparam("b_email"), email_enc=bindparam("b_email_enc"),
            email_hash=bindparam("b_email_hash"), updated_by=bindparam("b_updated_by"), modified_at=bindparam("b_modified_at"),
        ),
        rows,
    )


def bump_token_epoch(db: Session, tenant_id: int, user_ids) -> None:
    """Invalidates the access tokens of the given users of the tenant (they were deactivated)."""
    if not user_ids:
        return
    db.execute(
        update(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.id.in_(list(user_ids)))
        .values(token_epoch=LmsUser.token_epoch + 1).execution_options(synchronize_session=False)
    )


def assignment_counts(
    db: Session, tenant_id: int, course_id: int, today: date, *, q: str | None, role_code: str | None,
    is_active: bool | None, department: str | None, location: str | None,
) -> tuple[int, int]:
    """(eligible, assigned) over the WHOLE filter: eligible = active and not assigned to the course (an expired
    assignment does not count as assigned)."""
    assigned = LmsUser.id.in_(assigned_users_select(tenant_id, course_id, today))
    stmt = _filtered(
        select(
            func.count().filter(LmsUser.is_active.is_(True), ~assigned),
            func.count().filter(assigned),
        ).select_from(LmsUser).join(Role, Role.id == LmsUser.role_id),
        tenant_id, q=q, role_code=role_code, is_active=is_active, department=department, location=location,
    )
    eligible, assigned_n = db.execute(stmt).one()
    return int(eligible or 0), int(assigned_n or 0)


def resolve_batch_candidates(
    db: Session, tenant_id: int, course_id: int, today: date, *, department: str | None, location: str | None,
    exclude_ids: list[int],
) -> tuple[list[int], int]:
    """(eligible user ids, number of already-assigned users skipped) for every ACTIVE user matching the filter,
    minus `exclude_ids`. Ordered by id so the batch rows are stable."""
    assigned = LmsUser.id.in_(assigned_users_select(tenant_id, course_id, today))
    stmt = _filtered(
        select(LmsUser.id, assigned).where(LmsUser.is_active.is_(True)), tenant_id, q=None, role_code=None,
        is_active=None, department=department, location=location,
    )
    if exclude_ids:
        stmt = stmt.where(LmsUser.id.not_in(exclude_ids))
    rows = db.execute(stmt.order_by(LmsUser.id)).all()
    return [uid for uid, is_assigned in rows if not is_assigned], sum(1 for _, is_assigned in rows if is_assigned)


def _distinct(db: Session, tenant_id: int, column, extra=None) -> list[str]:
    stmt = select(column).where(
        LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True), column.is_not(None), func.btrim(column) != ""
    )
    if extra is not None:
        stmt = stmt.where(extra)
    return sorted({v.strip() for v in db.scalars(stmt.distinct())}, key=lambda v: (v.lower(), v))


def distinct_locations(db: Session, tenant_id: int) -> list[str]:
    return _distinct(db, tenant_id, LmsUser.location)


def distinct_departments(db: Session, tenant_id: int, location: str | None = None) -> list[str]:
    extra = func.lower(LmsUser.location) == location.strip().lower() if location else None
    return _distinct(db, tenant_id, LmsUser.department, extra)
