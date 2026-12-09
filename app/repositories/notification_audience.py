"""Who notifications go to: the learners of a course, users by role, and the scheduler's reminder candidates.
Read-only; every function filters on the tenant."""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from ..models import Course, QuizQuestion, Tenant, Batch, Enrollment, LmsUser, QuizAttempt, Role
from ..core.enums import BatchStatus, EnrollmentStatus

CANDIDATE_CAP = 5000  # reminder candidates per type, tenant and run; the next run picks up the rest


def active_tenants(db: Session) -> list[tuple[int, str]]:
    return [(int(i), n) for i, n in db.execute(select(Tenant.id, Tenant.name).where(Tenant.status == "Active").order_by(Tenant.id))]


def tenant_name(db: Session, tenant_id: int) -> str:
    return db.scalar(select(Tenant.name).where(Tenant.id == tenant_id)) or ""


def users_with_roles(db: Session, tenant_id: int, role_codes) -> list[tuple[LmsUser, str]]:
    """(user, role code) of the tenant's active users holding one of the (active) roles."""
    if not role_codes:
        return []
    stmt = (
        select(LmsUser, Role.code)
        .join(Role, Role.id == LmsUser.role_id)
        .where(
            LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True), Role.is_active.is_(True),
            Role.code.in_(list(role_codes)),
        )
        .order_by(LmsUser.id)
    )
    return [(u, str(code)) for u, code in db.execute(stmt)]


def _batch_join():
    return (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id)


def _learner_join():
    return (LmsUser.tenant_id == Enrollment.tenant_id) & (LmsUser.id == Enrollment.user_id)


def course_learners(
    db: Session, tenant_id: int, course_id: int, today: date, *, batch_id: uuid.UUID | None = None,
    include_completed: bool = True,
) -> list[tuple[int, int]]:
    """(enrolment id, user id) of the course's learners whose assignment is still open: enrolment and user active, and the
    batch (if any) scheduled, active and not past its end date."""
    stmt = (
        select(Enrollment.id, Enrollment.user_id)
        .join(LmsUser, _learner_join())
        .outerjoin(Batch, _batch_join())
        .where(
            Enrollment.tenant_id == tenant_id, Enrollment.course_id == course_id, Enrollment.is_active.is_(True),
            LmsUser.is_active.is_(True),
            or_(
                Enrollment.batch_id.is_(None),
                and_(Batch.is_active.is_(True), Batch.status == BatchStatus.SCHEDULED, Batch.end_date >= today),
            ),
        )
        .order_by(Enrollment.id)
    )
    if batch_id is not None:
        stmt = stmt.where(Enrollment.batch_id == batch_id)
    if not include_completed:
        stmt = stmt.where(Enrollment.status != EnrollmentStatus.COMPLETED)
    return [(int(e), int(u)) for e, u in db.execute(stmt)]


def enrollment_ids(db: Session, tenant_id: int, course_id: int, batch_id: uuid.UUID, user_ids) -> dict[int, int]:
    """{user id: enrolment id} of those users' active enrolments in the batch."""
    if not user_ids:
        return {}
    rows = db.execute(
        select(Enrollment.user_id, Enrollment.id).where(
            Enrollment.tenant_id == tenant_id, Enrollment.course_id == course_id, Enrollment.batch_id == batch_id,
            Enrollment.user_id.in_(list(user_ids)), Enrollment.is_active.is_(True),
        )
    )
    return {int(u): int(e) for u, e in rows}


def _pending_in_scheduled_batch(tenant_id: int):
    """Open, not completed enrolments of active learners in a scheduled batch of an active course."""
    return (
        select()
        .select_from(Enrollment)
        .join(Batch, _batch_join())
        .join(LmsUser, _learner_join())
        .join(Course, Course.id == Enrollment.course_id)
        .where(
            Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True), Enrollment.status != EnrollmentStatus.COMPLETED,
            LmsUser.is_active.is_(True), Batch.is_active.is_(True), Batch.status == BatchStatus.SCHEDULED,
            Course.status == "Active",
        )
    )


def upcoming_batch_starts(db: Session, tenant_id: int, today: date, last_day: date):
    """Rows (enrollment_id, user_id, course_id, course_name, batch_id, batch_name, start_date, end_date) of the pending
    enrolments whose batch starts between today and `last_day`."""
    stmt = (
        _pending_in_scheduled_batch(tenant_id)
        .add_columns(
            Enrollment.id.label("enrollment_id"), Enrollment.user_id, Course.id.label("course_id"),
            Course.name.label("course_name"), Batch.batch_id, Batch.name.label("batch_name"), Batch.start_date, Batch.end_date,
        )
        .where(Batch.start_date >= today, Batch.start_date <= last_day)
        .order_by(Batch.start_date, Enrollment.id)
        .limit(CANDIDATE_CAP)
    )
    return db.execute(stmt).all()


def assessment_deadlines(db: Session, tenant_id: int, today: date, last_day: date, *, final_category: str):
    """Rows (enrollment_id, user_id, course_id, course_name, batch_id, batch_name, deadline) of the pending enrolments of a
    course with a final assessment the learner has not passed, due (due date, else end date) between today and `last_day`."""
    deadline = func.coalesce(Batch.due_date, Batch.end_date)
    has_assessment = exists().where(QuizQuestion.course_id == Course.id, QuizQuestion.category == final_category)
    passed = exists().where(
        QuizAttempt.enrollment_id == Enrollment.id, QuizAttempt.module_id.is_(None), QuizAttempt.passed.is_(True),
        QuizAttempt.is_active.is_(True),
    )
    stmt = (
        _pending_in_scheduled_batch(tenant_id)
        .add_columns(
            Enrollment.id.label("enrollment_id"), Enrollment.user_id, Course.id.label("course_id"),
            Course.name.label("course_name"), Batch.batch_id, Batch.name.label("batch_name"), deadline.label("deadline"),
        )
        .where(deadline >= today, deadline <= last_day, has_assessment, ~passed)
        .order_by(deadline, Enrollment.id)
        .limit(CANDIDATE_CAP)
    )
    return db.execute(stmt).all()
