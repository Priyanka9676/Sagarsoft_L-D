"""Lookups the use cases share: a course, a user, an enrolment and its batch."""
from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, aliased

from ..models import Course, Batch, Enrollment, LmsUser
from ..core.enums import EnrollmentStatus


def in_team(user_id_column, manager_id: int | None) -> list:
    """WHERE conditions that keep only the direct reports of `manager_id`; none for None (the whole organisation).
    Use as `.where(*in_team(Enrollment.user_id, team))`."""
    if manager_id is None:
        return []
    member = aliased(LmsUser)  # aliased: the surrounding query usually selects from users too
    return [user_id_column.in_(select(member.id).where(member.manager_user_id == manager_id))]


def find_course(db: Session, course_id: int, *, active_only: bool = True) -> Course | None:
    """The course, by default only while it is Active."""
    q = select(Course).where(Course.id == course_id)
    if active_only:
        q = q.where(Course.is_active.is_(True))
    return db.scalars(q).first()


def find_user(db: Session, user_id: int, *, active_only: bool = False, lock: bool = False) -> LmsUser | None:
    q = select(LmsUser).where(LmsUser.id == user_id)
    if active_only:
        q = q.where(LmsUser.is_active.is_(True))
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return db.scalars(q).first()


def own_enrollment(db: Session, user: LmsUser, enrollment_id: int, *, lock: bool = False) -> Enrollment | None:
    """The enrolment, only if it belongs to this very user (learners never touch other learners' rows)."""
    q = select(Enrollment).where(
        Enrollment.id == enrollment_id, Enrollment.user_id == user.id, Enrollment.is_active.is_(True),
    )
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return db.scalars(q).first()


def enrollment_batch(db: Session, enrollment: Enrollment) -> Batch | None:
    if enrollment.batch_id is None:
        return None
    return db.scalars(
        select(Batch).where(Batch.batch_id == enrollment.batch_id, Batch.user_id == enrollment.user_id)
    ).first()


def is_expired(status: EnrollmentStatus, end_date: date | None, today: date) -> bool:
    return status != EnrollmentStatus.COMPLETED and end_date is not None and end_date < today


def can_review(status: EnrollmentStatus, end_date: date | None, today: date) -> bool:
    """A completed course can be opened again up to and including the batch end date (no end date: no limit)."""
    return status == EnrollmentStatus.COMPLETED and (end_date is None or end_date >= today)
