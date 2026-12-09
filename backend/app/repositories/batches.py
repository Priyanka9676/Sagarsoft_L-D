"""lms.batches queries (one row per learner, shared course_id + batch_id)."""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import func, or_, select, union
from sqlalchemy.orm import Session

from ..models import Course, Batch, Enrollment, LmsUser
from ..core.constants import LOCK_BATCHES
from ..core.enums import BatchStatus, EnrollmentStatus


def name_taken(db: Session, tenant_id: int, course_id: int, name: str) -> bool:
    return db.scalar(
        select(Batch.id).where(
            Batch.tenant_id == tenant_id, Batch.course_id == course_id, Batch.name == name, Batch.is_active.is_(True)
        ).limit(1)
    ) is not None


def add_all(db: Session, rows: list[Batch]) -> None:
    db.add_all(rows)


def rows_for_batch(db: Session, tenant_id: int, batch_id: uuid.UUID, *, lock: bool = False) -> list[Batch]:
    q = select(Batch).where(Batch.tenant_id == tenant_id, Batch.batch_id == batch_id, Batch.is_active.is_(True))
    if lock:
        q = q.with_for_update()
    return list(db.scalars(q))


def course_name(db: Session, course_id: int) -> str | None:
    return db.scalar(select(Course.name).where(Course.id == course_id))


def list_summaries(
    db: Session, tenant_id: int, *, course_id: int | None, status: BatchStatus | None, limit: int, offset: int
):
    completed = func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.COMPLETED)
    stmt = (
        select(
            Batch.batch_id, Batch.course_id, Course.name.label("course_name"), Batch.name, Batch.start_date, Batch.end_date,
            Batch.due_date, Batch.status, Batch.rejection_reason, func.count(Batch.id).label("member_count"),
            completed.label("completed_count"), func.max(Batch.created_at).label("created"),
        )
        .join(Course, Course.id == Batch.course_id)
        .outerjoin(
            Enrollment,
            (Enrollment.tenant_id == Batch.tenant_id) & (Enrollment.batch_id == Batch.batch_id) & (Enrollment.user_id == Batch.user_id),
        )
        .where(Batch.tenant_id == tenant_id, Batch.is_active.is_(True))
        .group_by(
            Batch.batch_id, Batch.course_id, Course.name, Batch.name, Batch.start_date, Batch.end_date, Batch.due_date,
            Batch.status, Batch.rejection_reason,
        )
    )
    if course_id is not None:
        stmt = stmt.where(Batch.course_id == course_id)
    if status is not None:
        stmt = stmt.where(Batch.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(func.max(Batch.created_at).desc(), Batch.batch_id).limit(limit).offset(offset)).all()
    return rows, total


def summary_counts(db: Session, tenant_id: int) -> tuple[int, int, int, int, int, int, int]:
    """(batches, scheduled, learners, approval batches, pending, approved, rejected) of the tenant's active batch rows,
    all distinct batches except the learners. The last four count only the batches created with approval required."""
    batches = func.distinct(Batch.batch_id)
    approval = func.count(batches).filter(Batch.has_approval.is_(True))
    return tuple(
        db.execute(
            select(
                func.count(batches),
                func.count(batches).filter(Batch.status == BatchStatus.SCHEDULED),
                func.count(func.distinct(Batch.user_id)),
                approval,
                func.count(batches).filter(Batch.has_approval.is_(True), Batch.status == BatchStatus.PENDING_APPROVAL),
                func.count(batches).filter(Batch.has_approval.is_(True), Batch.status == BatchStatus.SCHEDULED),
                func.count(batches).filter(Batch.has_approval.is_(True), Batch.status == BatchStatus.REJECTED),
            ).where(Batch.tenant_id == tenant_id, Batch.is_active.is_(True))
        ).one()
    )


def members(db: Session, tenant_id: int, batch_id: uuid.UUID):
    """(LmsUser, enrolment status | None) of every learner in the batch, by name."""
    return db.execute(
        select(LmsUser, Enrollment.status)
        .join(Batch, (Batch.tenant_id == LmsUser.tenant_id) & (Batch.user_id == LmsUser.id))
        .outerjoin(
            Enrollment,
            (Enrollment.tenant_id == Batch.tenant_id) & (Enrollment.batch_id == Batch.batch_id) & (Enrollment.user_id == Batch.user_id),
        )
        .where(Batch.tenant_id == tenant_id, Batch.batch_id == batch_id, Batch.is_active.is_(True))
        .order_by(LmsUser.name)
    ).all()


# ----------------------------------------------------------------------------------- already assigned
_ENROLLMENT_BATCH = (
    (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id)
)
_REASON_RANK = {"completed": 0, "enrolled": 1, "pending_batch": 2}


def lock_batch_creation(db: Session, tenant_id: int) -> None:
    """Serialises batch creation of one tenant for the rest of the transaction, so the assigned check and the
    insert of two concurrent batches cannot interleave."""
    db.execute(select(func.pg_advisory_xact_lock(LOCK_BATCHES, tenant_id)))


def _enrolment_live(today: date):
    """An active enrolment still counts as an assignment unless it has expired: not completed, and the due date (else the
    batch end date) is before today. A completed enrolment, or one without dates, never expires. Needs `Batch` outer-joined."""
    expiry = func.coalesce(Batch.due_date, Batch.end_date)
    return Enrollment.is_active.is_(True) & or_(Enrollment.status == EnrollmentStatus.COMPLETED, expiry.is_(None), expiry >= today)


def _batch_pending():
    """A row of an active batch still waiting for approval. A scheduled row is not counted: the learner's enrolment says
    whether the assignment is still live, because only an enrolment can expire."""
    return Batch.is_active.is_(True) & (Batch.status == BatchStatus.PENDING_APPROVAL)


def assigned_users_select(tenant_id: int, course_id: int, today: date):
    """SELECT user_id of every user currently assigned to the course: a live (not expired) active enrolment, or a row of an
    active batch that is pending approval. Usable as a subquery."""
    enrolled = (
        select(Enrollment.user_id).select_from(Enrollment).outerjoin(Batch, _ENROLLMENT_BATCH)
        .where(Enrollment.tenant_id == tenant_id, Enrollment.course_id == course_id, _enrolment_live(today))
    )
    pending = select(Batch.user_id).where(Batch.tenant_id == tenant_id, Batch.course_id == course_id, _batch_pending())
    return union(enrolled, pending)


def assigned_user_reasons(
    db: Session, tenant_id: int, course_id: int, today: date, user_ids=None
) -> dict[int, tuple[str, str | None]]:
    """{user_id: (reason, batch_name)} for the users currently assigned to the course (see `assigned_users_select`);
    reason precedence is completed > enrolled > pending_batch. `user_ids=None` means every user of the tenant."""
    ids = None if user_ids is None else list(user_ids)
    if ids is not None and not ids:
        return {}
    out: dict[int, tuple[str, str | None]] = {}

    def offer(user_id: int, reason: str, name: str | None) -> None:
        cur = out.get(user_id)
        if cur is None or _REASON_RANK[reason] < _REASON_RANK[cur[0]]:
            out[user_id] = (reason, name)

    enr = (
        select(Enrollment.user_id, Enrollment.status, Batch.name)
        .select_from(Enrollment)
        .outerjoin(Batch, _ENROLLMENT_BATCH)
        .where(Enrollment.tenant_id == tenant_id, Enrollment.course_id == course_id, _enrolment_live(today))
    )
    pend = select(Batch.user_id, Batch.name).where(Batch.tenant_id == tenant_id, Batch.course_id == course_id, _batch_pending())
    if ids is not None:
        enr = enr.where(Enrollment.user_id.in_(ids))
        pend = pend.where(Batch.user_id.in_(ids))
    for user_id, st, name in db.execute(enr):
        offer(user_id, "completed" if st == EnrollmentStatus.COMPLETED else "enrolled", name)
    for user_id, name in db.execute(pend):
        offer(user_id, "pending_batch", name)
    return out
