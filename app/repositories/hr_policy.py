"""General Policy Documents queries. Every statement filters on the tenant. No commits, no HTTP errors.

Each function is one SQL statement (the paged ones read the total in the same statement with a window count); nothing
here is meant to be called inside a loop."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import and_, func, literal_column, or_, select, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Session

from ..core.constants import LOCK_HR_POLICY
from ..core.utils import escape_like
from ..core.enums import HrPolicyStatus
from ..models import HrPolicy, HrPolicyAcknowledgement, HrPolicyVersion, HrPolicyWorkflowHistory, LmsUser

P, V, H, A = HrPolicy, HrPolicyVersion, HrPolicyWorkflowHistory, HrPolicyAcknowledgement


def _like(q: str) -> str:
    return f"%{escape_like(q)}%"


def _page(db: Session, stmt, limit: int, offset: int) -> tuple[list, int]:
    """(rows, total) in one statement. `total` is 0 when the page is past the end (see `count`)."""
    rows = db.execute(stmt.add_columns(func.count().over().label("total")).limit(limit).offset(offset)).all()
    return rows, (rows[0].total if rows else 0)


def count(db: Session, stmt) -> int:
    return db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0


def _applies_to(column, user_value):
    """A policy's department / location is empty (everyone) or equals the user's, ignoring case and outer spaces."""
    return or_(column.is_(None), column == "", func.lower(func.trim(column)) == func.lower(func.trim(user_value)))


def _matches(column, value: str | None):
    """`_applies_to` for one known user: the value is normalised here instead of in SQL."""
    return or_(column.is_(None), column == "", func.lower(func.trim(column)) == (value or "").strip().lower())


def _visible_to(user: LmsUser):
    """The policy applies to this user's department AND location (an empty one applies to everyone)."""
    return and_(_matches(P.department, user.department), _matches(P.location, user.location))


def _active_users_in_scope(tenant_id: int):
    return and_(
        LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True),
        _applies_to(P.department, LmsUser.department), _applies_to(P.location, LmsUser.location),
    )


def _ack_of(tenant_id: int, version_id, user_id):
    return and_(A.tenant_id == tenant_id, A.policy_version_id == version_id, A.user_id == user_id)


# ------------------------------------------------------------------------------------------------ loading and writing
def lock_policy_identity(db: Session, tenant_id: int) -> None:
    """Serialises one tenant's creates, renames and restores for the rest of the transaction (PostgreSQL only)."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(select(func.pg_advisory_xact_lock(LOCK_HR_POLICY, tenant_id)))


def active_clashes(
    db: Session, tenant_id: int, *, number: str | None, name: str, exclude_id: int | None = None
) -> list[tuple[str, str]]:
    """(policy_number, policy_name) of the ACTIVE policies already using that number or name, ignoring case."""
    same = [func.lower(P.policy_name) == name.lower()]
    if number is not None:
        same.append(func.lower(P.policy_number) == number.lower())
    stmt = select(P.policy_number, P.policy_name).where(P.tenant_id == tenant_id, P.is_active.is_(True), or_(*same))
    if exclude_id is not None:
        stmt = stmt.where(P.id != exclude_id)
    return [(n, t) for n, t in db.execute(stmt).all()]


def add(db: Session, row) -> None:
    """Insert a new row (the caller flushes to get its id)."""
    db.add(row)


def add_history(db: Session, entry: HrPolicyWorkflowHistory) -> None:
    db.add(entry)


def policy(db: Session, tenant_id: int, policy_id: int, *, lock: bool = False) -> HrPolicy | None:
    stmt = select(P).where(P.tenant_id == tenant_id, P.id == policy_id)
    if lock:
        stmt = stmt.with_for_update()
    return db.scalars(stmt).first()


def version(db: Session, tenant_id: int, version_id: int) -> HrPolicyVersion | None:
    return db.scalars(select(V).where(V.tenant_id == tenant_id, V.id == version_id)).first()


def version_with_policy(
    db: Session, tenant_id: int, version_id: int, *, published_only: bool = False, lock: bool = False,
    reader: LmsUser | None = None,
):
    """(HrPolicyVersion, HrPolicy) or None. `lock` locks both rows for the rest of the transaction. With a `reader`,
    only a version whose policy applies to that user is found."""
    stmt = (
        select(V, P).join(P, and_(P.tenant_id == V.tenant_id, P.id == V.policy_id))
        .where(V.tenant_id == tenant_id, V.id == version_id)
    )
    if published_only:
        stmt = stmt.where(V.status == HrPolicyStatus.PUBLISHED)
    if reader is not None:
        stmt = stmt.where(_visible_to(reader))
    if lock:
        stmt = stmt.with_for_update()
    return db.execute(stmt).first()


def latest_version_number(db: Session, tenant_id: int, policy_id: int) -> str | None:
    return db.scalar(
        select(V.version_number).where(V.tenant_id == tenant_id, V.policy_id == policy_id).order_by(V.id.desc()).limit(1)
    )


def versions(db: Session, tenant_id: int, policy_id: int) -> list[HrPolicyVersion]:
    return list(db.scalars(select(V).where(V.tenant_id == tenant_id, V.policy_id == policy_id).order_by(V.id.desc())))


def history(db: Session, tenant_id: int, version_ids: list[int]):
    """(HrPolicyWorkflowHistory, actor name) of all the versions at once, newest first."""
    if not version_ids:
        return []
    return db.execute(
        select(H, LmsUser.name)
        .outerjoin(LmsUser, and_(LmsUser.tenant_id == H.tenant_id, LmsUser.id == H.actor_id))
        .where(H.tenant_id == tenant_id, H.policy_version_id.in_(version_ids))
        .order_by(H.created_at.desc(), H.id.desc())
    ).all()


# ------------------------------------------------------------------------------------------------ admin list
def admin_list_select(
    tenant_id: int, *, q: str | None, category: str | None, department: str | None, location: str | None,
    status: HrPolicyStatus | None, mandatory_only: bool, include_deleted: bool,
):
    stmt = (
        select(P, V.id.label("version_id"), V.version_number, V.status, V.effective_date, V.original_filename)
        .outerjoin(V, and_(V.tenant_id == P.tenant_id, V.id == P.current_version_id))
        .where(P.tenant_id == tenant_id)
    )
    if not include_deleted:
        stmt = stmt.where(P.is_active.is_(True))
    if q:
        stmt = stmt.where(or_(P.policy_name.ilike(_like(q), escape="\\"), P.policy_number.ilike(_like(q), escape="\\")))
    for column, value in ((P.category, category), (P.department, department), (P.location, location), (V.status, status)):
        if value:
            stmt = stmt.where(column == value)
    if mandatory_only:
        stmt = stmt.where(P.is_mandatory.is_(True))
    return stmt.order_by(P.modified_at.desc(), P.id.desc())


def page(db: Session, stmt, limit: int, offset: int) -> tuple[list, int]:
    return _page(db, stmt, limit, offset)


def user_places(db: Session, tenant_id: int) -> list[tuple[str | None, str | None]]:
    """Every distinct (location, department) pair among the tenant's users: both admin drop-downs from one statement."""
    stmt = select(func.trim(LmsUser.location), func.trim(LmsUser.department)).where(LmsUser.tenant_id == tenant_id)
    return [(location, department) for location, department in db.execute(stmt.distinct()).all()]


# ------------------------------------------------------------------------------------------------ acknowledgement
def my_policies_select(tenant_id: int, user: LmsUser, *, q: str | None = None, pending_only: bool = False):
    """Published policies that apply to `user`, with their own view / acknowledgement times."""
    stmt = (
        select(
            P.id.label("policy_id"), P.policy_number, P.policy_name, P.category, P.is_mandatory,
            V.id.label("version_id"), V.version_number, V.effective_date, A.viewed_at, A.acknowledged_at,
        )
        .join(V, and_(V.tenant_id == P.tenant_id, V.id == P.published_version_id))
        .outerjoin(A, _ack_of(tenant_id, V.id, user.id))
        .where(
            P.tenant_id == tenant_id, P.is_active.is_(True),
            _visible_to(user),
        )
    )
    if q:
        stmt = stmt.where(or_(*(
            c.ilike(_like(q), escape="\\") for c in (P.policy_number, P.policy_name, P.category, V.version_number)
        )))
    if pending_only:
        stmt = stmt.where(A.acknowledged_at.is_(None))
    return stmt.order_by(P.is_mandatory.desc(), P.policy_name, P.id)


def rows(db: Session, stmt) -> list:
    return db.execute(stmt).all()


def mark_viewed(db: Session, tenant_id: int, version_id: int, user_id: int, now: datetime):
    """Creates the user's row for the version or fills its missing view time, in one statement. The first view time
    is kept. Returns (viewed_at, acknowledged_at)."""
    insert = (postgresql if db.get_bind().dialect.name == "postgresql" else sqlite).insert
    stmt = insert(A).values(
        tenant_id=tenant_id, policy_version_id=version_id, user_id=user_id, viewed_at=now, created_at=now,
        modified_at=now, created_by=user_id, updated_by=user_id,
    )
    stmt = stmt.on_conflict_do_update(
        index_elements=["tenant_id", "policy_version_id", "user_id"],
        set_={"viewed_at": func.coalesce(A.viewed_at, stmt.excluded.viewed_at)},
    ).returning(A.viewed_at, A.acknowledged_at)
    return db.execute(stmt).one()


def version_and_my_ack(db: Session, tenant_id: int, version_id: int, user: LmsUser):
    """(version id, viewed_at, acknowledged_at) of a PUBLISHED version that applies to the user, or None."""
    return db.execute(
        select(V.id, A.viewed_at, A.acknowledged_at)
        .join(P, and_(P.tenant_id == V.tenant_id, P.id == V.policy_id))
        .outerjoin(A, _ack_of(tenant_id, V.id, user.id))
        .where(V.tenant_id == tenant_id, V.id == version_id, V.status == HrPolicyStatus.PUBLISHED, _visible_to(user))
    ).first()


def acknowledge(
    db: Session, tenant_id: int, version_id: int, user_id: int, now: datetime, ip: str | None, user_agent: str | None
) -> bool:
    """False when it was already acknowledged (a double submit cannot overwrite the first time)."""
    result = db.execute(
        update(A)
        .where(_ack_of(tenant_id, version_id, user_id), A.viewed_at.is_not(None), A.acknowledged_at.is_(None))
        .values(acknowledged_at=now, ip_address=ip, user_agent=user_agent, modified_at=now, updated_by=user_id)
    )
    return result.rowcount == 1


# ------------------------------------------------------------------------------------------------ dashboard and reports
def dashboard_counts(db: Session, tenant_id: int):
    def total(model, *where):
        return select(func.count()).select_from(model).where(model.tenant_id == tenant_id, *where).scalar_subquery()

    live = (P.is_active.is_(True), P.published_version_id.is_not(None))
    return db.execute(select(
        total(P, *live).label("total_published"),
        total(P, *live, P.is_mandatory.is_(True)).label("mandatory_published"),
        total(V, V.status == HrPolicyStatus.PENDING_REVIEW).label("pending_review"),
        total(A, A.acknowledged_at.is_not(None)).label("total_acknowledgements"),
    )).one()


def policy_options(db: Session, tenant_id: int, *, include_unpublished: bool):
    on = and_(V.tenant_id == P.tenant_id, V.id == P.published_version_id)
    stmt = select(P.id.label("policy_id"), P.policy_name, V.id.label("version_id"), V.version_number)
    stmt = stmt.outerjoin(V, on) if include_unpublished else stmt.join(V, on)
    return db.execute(stmt.where(P.tenant_id == tenant_id, P.is_active.is_(True)).order_by(P.policy_name, P.id)).all()


def employee_status_select(tenant_id: int):
    """One row per published policy with its audience, view and acknowledgement counts (one grouped join)."""
    return (
        select(
            P.id.label("policy_id"), P.policy_name, V.id.label("version_id"), V.version_number,
            func.count(LmsUser.id).label("total_employees"),
            func.count(A.viewed_at).label("viewed_count"),
            func.count(A.acknowledged_at).label("acknowledged_count"),
        )
        .join(V, and_(V.tenant_id == P.tenant_id, V.id == P.published_version_id))
        .outerjoin(LmsUser, _active_users_in_scope(tenant_id))
        .outerjoin(A, _ack_of(tenant_id, V.id, LmsUser.id))
        .where(P.tenant_id == tenant_id, P.is_active.is_(True))
        .group_by(P.id, P.policy_name, V.id, V.version_number)
        .order_by(P.policy_name, P.id)
    )


def viewed_select(tenant_id: int, version_id: int):
    return (
        select(
            LmsUser.id.label("user_id"), LmsUser.employee_code, LmsUser.name, LmsUser.location, LmsUser.department,
            A.viewed_at, A.acknowledged_at,
        )
        .join(LmsUser, and_(LmsUser.tenant_id == A.tenant_id, LmsUser.id == A.user_id))
        .where(A.tenant_id == tenant_id, A.policy_version_id == version_id, A.viewed_at.is_not(None))
        .order_by(A.viewed_at.desc(), A.id.desc())
    )


def _audience(tenant_id: int, version_id: int, *columns):
    """`columns` over every active user the version's policy applies to, with that user's acknowledgement row."""
    return (
        select(*columns).select_from(V)
        .join(P, and_(P.tenant_id == V.tenant_id, P.id == V.policy_id))
        .join(LmsUser, _active_users_in_scope(tenant_id))
        .outerjoin(A, _ack_of(tenant_id, V.id, LmsUser.id))
        .where(V.tenant_id == tenant_id, V.id == version_id)
    )


def pending_select(tenant_id: int, version_id: int):
    return (
        _audience(
            tenant_id, version_id, LmsUser.id.label("user_id"), LmsUser.employee_code, LmsUser.name, LmsUser.location,
            LmsUser.department, LmsUser.email_enc, V.publish_date,
        )
        .where(A.acknowledged_at.is_(None))
        .order_by(LmsUser.name, LmsUser.id)
    )


def department_compliance_select(tenant_id: int, version_id: int):
    department = func.coalesce(func.nullif(func.trim(LmsUser.department), literal_column("''")), literal_column("'Unassigned'"))
    same = func.lower(department)  # "Sales" and "sales " are one department, as they are when matching a policy
    return (
        _audience(
            tenant_id, version_id, func.min(department).label("department"),
            func.count(LmsUser.id).label("total_employees"), func.count(A.viewed_at).label("viewed"),
            func.count(A.acknowledged_at).label("acknowledged"),
        )
        .group_by(same)
        .order_by(same)
    )


def version_history_select(tenant_id: int, policy_id: int | None):
    stmt = (
        select(
            V.id.label("version_id"), P.policy_name, V.version_number, V.status, LmsUser.name.label("uploaded_by"),
            V.uploaded_at, V.approval_date, V.publish_date,
        )
        .join(P, and_(P.tenant_id == V.tenant_id, P.id == V.policy_id))
        .outerjoin(LmsUser, and_(LmsUser.tenant_id == V.tenant_id, LmsUser.id == V.uploaded_by))
        .where(V.tenant_id == tenant_id)
    )
    if policy_id is not None:
        stmt = stmt.where(V.policy_id == policy_id)
    return stmt.order_by(P.policy_name, V.uploaded_at.desc(), V.id.desc())
