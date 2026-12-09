"""Enrolments that are still pending (candidates for a training reminder)."""
from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Course, Batch, Enrollment, LmsUser
from ..core.enums import EnrollmentStatus

REMINDER_ROW_CAP = 5000


def pending_enrollments(db: Session, tenant_id: int, *, course_id: int | None, batch_id: uuid.UUID | None):
    """Rows of (enrollment id, user id, user name, course name, batch due date, batch end date)."""
    stmt = (
        select(Enrollment.id, LmsUser.id, LmsUser.name, Course.name, Batch.due_date, Batch.end_date)
        .join(LmsUser, (LmsUser.tenant_id == Enrollment.tenant_id) & (LmsUser.id == Enrollment.user_id))
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(
            Batch,
            (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id),
        )
        .where(
            Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True), LmsUser.is_active.is_(True),
            Enrollment.status != EnrollmentStatus.COMPLETED,
            Course.status == "Active",  # no "finish your course" reminder for a course learners can't open
        )
        .limit(REMINDER_ROW_CAP)
    )
    if course_id is not None:
        stmt = stmt.where(Enrollment.course_id == course_id)
    if batch_id is not None:
        stmt = stmt.where(Enrollment.batch_id == batch_id)
    return db.execute(stmt).all()
