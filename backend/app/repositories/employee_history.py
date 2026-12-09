"""Employee Training History queries: the employees with the totals of their trainings, and the full learning record of
one employee over their tenure. EVERY query is filtered by the caller's tenant_id before anything else.

A training is an active enrolment (a removed or reassigned one is not); the period filters `enrollments.created_at`,
as in the other reports. Former (deactivated) employees keep their history and are listed too.
"""
from __future__ import annotations

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, aliased

from ..models import Course, Batch, Enrollment, LmsCertificate, LmsUser, Role
from ..core.utils import escape_like
from ..core.enums import EnrollmentStatus
from ..schemas.common import DateRange
from .reports import final_assessment_columns


def _like(text: str) -> str:
    return "%" + escape_like(text.strip()) + "%"


def _certificate_join():
    """The enrolment's certificate, unless it was revoked."""
    return (LmsCertificate.enrollment_id == Enrollment.id) & (LmsCertificate.is_active.is_(True))


def _batch_join():
    return (
        (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id)
    )


# ----------------------------------------------------------------------------------------------------- the list
def _training_totals(tenant_id: int, rng: DateRange):
    """Per employee: trainings, completed, in progress, hours of the completed courses, certificates, last completion."""
    done = Enrollment.status == EnrollmentStatus.COMPLETED
    stmt = (
        select(
            Enrollment.user_id.label("user_id"),
            func.count(Enrollment.id).label("trainings"),
            func.count(Enrollment.id).filter(done).label("completed"),
            func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.IN_PROGRESS).label("in_progress"),
            func.coalesce(func.sum(case((done, Course.duration_hours), else_=0)), 0).label("hours"),
            func.count(LmsCertificate.id).label("certificates"),
            func.max(Enrollment.completed_at).label("last_completed_at"),
        )
        .select_from(Enrollment)
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(LmsCertificate, _certificate_join())
        .where(Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True))
        .group_by(Enrollment.user_id)
    )
    return rng.apply(stmt, Enrollment.created_at).subquery("totals")


def _employee_filters(stmt, *, q: str | None, department: str | None, location: str | None, state: str):
    if q:
        like = _like(q)
        stmt = stmt.where(
            LmsUser.name.ilike(like, escape="\\") | LmsUser.employee_code.ilike(like, escape="\\")
            | LmsUser.email.ilike(like, escape="\\")
        )
    if department:
        stmt = stmt.where(func.trim(LmsUser.department) == department)
    if location:
        stmt = stmt.where(func.trim(LmsUser.location) == location)
    if state == "active":
        stmt = stmt.where(LmsUser.is_active.is_(True))
    elif state == "inactive":
        stmt = stmt.where(LmsUser.is_active.is_(False))
    return stmt


def employee_rows(
    db: Session, tenant_id: int, rng: DateRange, *, offset: int | None, limit: int | None, **filters
) -> list:
    """One row per employee of the tenant, by name: the profile fields and the totals of their trainings (0 when none)."""
    t = _training_totals(tenant_id, rng)
    stmt = (
        select(
            LmsUser.id.label("user_id"), LmsUser.employee_code, LmsUser.name, LmsUser.email, LmsUser.department,
            LmsUser.location, LmsUser.designation, LmsUser.is_active,
            func.coalesce(t.c.trainings, 0).label("trainings"), func.coalesce(t.c.completed, 0).label("completed"),
            func.coalesce(t.c.in_progress, 0).label("in_progress"), func.coalesce(t.c.hours, 0).label("hours"),
            func.coalesce(t.c.certificates, 0).label("certificates"), t.c.last_completed_at,
        )
        .outerjoin(t, t.c.user_id == LmsUser.id)
        .where(LmsUser.tenant_id == tenant_id)
    )
    stmt = _employee_filters(stmt, **filters).order_by(func.lower(LmsUser.name), LmsUser.id)
    if offset is not None:
        stmt = stmt.offset(offset)
    if limit is not None:
        stmt = stmt.limit(limit)
    return db.execute(stmt).all()


def employee_totals(db: Session, tenant_id: int, rng: DateRange, **filters):
    """(employees, employees with a training, trainings, completed, hours, certificates) over the WHOLE filter."""
    t = _training_totals(tenant_id, rng)
    stmt = (
        select(
            func.count(LmsUser.id), func.count(t.c.user_id), func.coalesce(func.sum(t.c.trainings), 0),
            func.coalesce(func.sum(t.c.completed), 0), func.coalesce(func.sum(t.c.hours), 0),
            func.coalesce(func.sum(t.c.certificates), 0),
        )
        .outerjoin(t, t.c.user_id == LmsUser.id)
        .where(LmsUser.tenant_id == tenant_id)
    )
    return db.execute(_employee_filters(stmt, **filters)).one()


def employee_places(db: Session, tenant_id: int) -> tuple[list[str], list[str]]:
    """(locations, departments) of the tenant's employees, trimmed, blanks left out, sorted."""
    loc, dept = func.trim(LmsUser.location), func.trim(LmsUser.department)
    users = LmsUser.tenant_id == tenant_id
    locations = [r[0] for r in db.execute(select(loc).where(users, loc != "").distinct().order_by(loc))]
    departments = [r[0] for r in db.execute(select(dept).where(users, dept != "").distinct().order_by(dept))]
    return locations, departments


# ------------------------------------------------------------------------------------------- one employee
def profile(db: Session, tenant_id: int, user_id: int):
    """(user, role name, manager's name) of an employee of the tenant (former ones included), or None."""
    manager = aliased(LmsUser)
    return db.execute(
        select(LmsUser, Role.name, manager.name)
        .outerjoin(Role, Role.id == LmsUser.role_id)
        .outerjoin(manager, (manager.tenant_id == LmsUser.tenant_id) & (manager.id == LmsUser.manager_user_id))
        .where(LmsUser.tenant_id == tenant_id, LmsUser.id == user_id)
    ).first()


def trainings(db: Session, tenant_id: int, user_id: int, rng: DateRange) -> list:
    """Every active enrolment of the employee in the period, newest first, with its course, batch, final-assessment
    score and attempts, and certificate."""
    shown, attempts = final_assessment_columns()
    stmt = (
        select(
            Enrollment.id.label("enrollment_id"), Enrollment.course_id, Course.code.label("course_code"),
            Course.name.label("course_name"), Course.category, Course.duration_hours, Batch.name.label("batch_name"),
            Batch.due_date, Enrollment.status, Enrollment.progress_pct, Enrollment.created_at, Enrollment.started_at,
            Enrollment.completed_at, func.coalesce(shown, LmsCertificate.score).label("quiz_score"),
            attempts.label("attempt_count"), LmsCertificate.id.label("certificate_id"),
            LmsCertificate.number.label("certificate_number"), LmsCertificate.issued_at.label("certificate_issued_at"),
            LmsCertificate.valid_until.label("certificate_valid_until"),
        )
        .select_from(Enrollment)
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(Batch, _batch_join())
        .outerjoin(LmsCertificate, _certificate_join())
        .where(Enrollment.tenant_id == tenant_id, Enrollment.user_id == user_id, Enrollment.is_active.is_(True))
    )
    stmt = rng.apply(stmt, Enrollment.created_at).order_by(Enrollment.created_at.desc(), Enrollment.id.desc())
    return db.execute(stmt).all()
