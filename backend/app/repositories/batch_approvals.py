"""Queries behind GET /lms/batch-approvals: the batches that went through approval, with who requested / decided them."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from ..models import Course, Batch, Enrollment, LmsUser
from ..core.enums import BatchStatus, EnrollmentStatus


def list_rows(db: Session, tenant_id: int, *, course_id: int | None, status: BatchStatus | None, limit: int, offset: int):
    """One row per batch created while approval was required (`has_approval`), newest request first. The per-learner rows
    of a batch share created_by / approved_by / approved_at, so they are grouped on; `requested_at` is the first row's."""
    requester, decider = aliased(LmsUser), aliased(LmsUser)
    completed = func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.COMPLETED)
    requested_at = func.min(Batch.created_at)
    stmt = (
        select(
            Batch.batch_id, Batch.course_id, Course.name.label("course_name"), Batch.name, Batch.start_date, Batch.end_date,
            Batch.due_date, Batch.status, Batch.rejection_reason, func.count(Batch.id).label("member_count"),
            completed.label("completed_count"), requested_at.label("requested_at"), Batch.approved_at,
            requester.name.label("requested_by"), decider.name.label("approved_by"),
        )
        .join(Course, Course.id == Batch.course_id)
        .outerjoin(
            Enrollment,
            (Enrollment.tenant_id == Batch.tenant_id) & (Enrollment.batch_id == Batch.batch_id) & (Enrollment.user_id == Batch.user_id),
        )
        .outerjoin(requester, (requester.tenant_id == Batch.tenant_id) & (requester.id == Batch.created_by))
        .outerjoin(decider, (decider.tenant_id == Batch.tenant_id) & (decider.id == Batch.approved_by))
        .where(Batch.tenant_id == tenant_id, Batch.is_active.is_(True), Batch.has_approval.is_(True))
        .group_by(
            Batch.batch_id, Batch.course_id, Course.name, Batch.name, Batch.start_date, Batch.end_date, Batch.due_date,
            Batch.status, Batch.rejection_reason, Batch.approved_at, requester.name, decider.name,
        )
    )
    if course_id is not None:
        stmt = stmt.where(Batch.course_id == course_id)
    if status is not None:
        stmt = stmt.where(Batch.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(requested_at.desc(), Batch.batch_id).limit(limit).offset(offset)).all()
    return rows, total
