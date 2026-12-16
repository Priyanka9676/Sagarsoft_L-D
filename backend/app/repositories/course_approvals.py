"""Queries behind the Approvals page: the courses that needed approval, and who asked for and decided them."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from ..models import Course, CourseModule, LmsUser, QuizQuestion
from ..core.enums import CourseApprovalStatus


def _requested(created_by: int | None) -> list:
    """Courses sent for approval (drafts are not); only the ones `created_by` asked for, when given."""
    where = [Course.approval_requested_at.is_not(None)]
    if created_by is not None:
        where.append(Course.created_by == created_by)
    return where


def list_rows(
    db: Session, *, status: CourseApprovalStatus | None, created_by: int | None, limit: int, offset: int
) -> tuple[list, int]:
    """(rows, total): pending requests first, then the newest."""
    requester, decider = aliased(LmsUser), aliased(LmsUser)
    modules = (
        select(func.count(CourseModule.id))
        .where(CourseModule.course_id == Course.id, CourseModule.is_active.is_(True))
        .correlate(Course).scalar_subquery()
    )
    questions = (
        select(func.count(QuizQuestion.id)).where(QuizQuestion.course_id == Course.id).correlate(Course).scalar_subquery()
    )
    where = _requested(created_by)
    if status is not None:
        where.append(Course.approval_status == status)
    stmt = (
        select(
            Course.id.label("course_id"), Course.code, Course.name, Course.category,
            Course.approval_status.label("status"), Course.rejection_reason, modules.label("module_count"),
            questions.label("question_count"), Course.approval_requested_at.label("requested_at"),
            requester.name.label("requested_by"), Course.approved_at.label("decided_at"),
            decider.name.label("decided_by"),
        )
        .outerjoin(requester, requester.id == Course.created_by)
        .outerjoin(decider, decider.id == Course.approved_by)
        .where(*where)
        .order_by(
            (Course.approval_status != CourseApprovalStatus.PENDING), Course.approval_requested_at.desc(), Course.id.desc()
        )
    )
    total = db.scalar(select(func.count(Course.id)).where(*where)) or 0
    return db.execute(stmt.limit(limit).offset(offset)).all(), total


def status_counts(db: Session, *, created_by: int | None) -> dict[CourseApprovalStatus, int]:
    stmt = (
        select(Course.approval_status, func.count(Course.id)).where(*_requested(created_by)).group_by(Course.approval_status)
    )
    return dict(db.execute(stmt).all())


def locked_course(db: Session, course_id: int) -> Course | None:
    """The course, locked for the rest of the transaction, so two decisions cannot cross."""
    return db.scalars(
        select(Course).where(Course.id == course_id).with_for_update(of=Course)
        .execution_options(populate_existing=True)
    ).first()


def has_active_module(db: Session, course_id: int) -> bool:
    return db.scalar(
        select(CourseModule.id).where(CourseModule.course_id == course_id, CourseModule.is_active.is_(True)).limit(1)
    ) is not None


def has_question(db: Session, course_id: int) -> bool:
    return db.scalar(select(QuizQuestion.id).where(QuizQuestion.course_id == course_id).limit(1)) is not None
