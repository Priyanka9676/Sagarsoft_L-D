"""Tenant-scoped lookups. Every function takes the tenant id of the authenticated user and filters on it,
so a foreign id behaves exactly like a missing one (callers answer 404)."""
from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Course, TenantCourse, Batch, Enrollment, LmsUser
from ..core.enums import EnrollmentStatus


def assigned_course(db: Session, tenant_id: int, course_id: int, *, active_only: bool = True) -> Course | None:
    """The course, only if it is assigned to the tenant (row in kan.tenant_courses) and (by default) Active."""
    q = (
        select(Course)
        .join(TenantCourse, TenantCourse.course_id == Course.id)
        .where(TenantCourse.tenant_id == tenant_id, Course.id == course_id)
    )
    if active_only:
        q = q.where(Course.status == "Active")
    return db.scalars(q).first()


def tenant_user(db: Session, tenant_id: int, user_id: int, *, active_only: bool = False, lock: bool = False) -> LmsUser | None:
    q = select(LmsUser).where(LmsUser.tenant_id == tenant_id, LmsUser.id == user_id)
    if active_only:
        q = q.where(LmsUser.is_active.is_(True))
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return db.scalars(q).first()


def own_enrollment(db: Session, user: LmsUser, enrollment_id: int, *, lock: bool = False) -> Enrollment | None:
    """The enrolment, only if it belongs to this very user (learners never touch other learners' rows)."""
    q = select(Enrollment).where(
        Enrollment.tenant_id == user.tenant_id, Enrollment.id == enrollment_id, Enrollment.user_id == user.id,
        Enrollment.is_active.is_(True),
    )
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return db.scalars(q).first()


def enrollment_batch(db: Session, enrollment: Enrollment) -> Batch | None:
    if enrollment.batch_id is None:
        return None
    return db.scalars(
        select(Batch).where(
            Batch.tenant_id == enrollment.tenant_id, Batch.batch_id == enrollment.batch_id, Batch.user_id == enrollment.user_id
        )
    ).first()


def is_expired(status: EnrollmentStatus, end_date: date | None, today: date) -> bool:
    return status != EnrollmentStatus.COMPLETED and end_date is not None and end_date < today


def can_review(status: EnrollmentStatus, end_date: date | None, today: date) -> bool:
    """A completed course can be opened again up to and including the batch end date (no end date: no limit)."""
    return status == EnrollmentStatus.COMPLETED and (end_date is None or end_date >= today)
