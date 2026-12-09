"""Courses assigned to a tenant (kan.tenant_courses is the source of truth)."""
from __future__ import annotations

from sqlalchemy import and_, exists, func, select
from sqlalchemy.orm import Session

from ..models import Course, CourseModule, QuizQuestion, ScormPackage, TenantCourse


def _course_query(tenant_id: int, status: str | None = "Active"):
    """`status` is "Active", "Inactive" or None (both)."""
    active_modules = select(func.count(CourseModule.id)).where(
        CourseModule.course_id == Course.id, CourseModule.status == "Active"
    ).correlate(Course).scalar_subquery()
    scorm_module = exists().where(
        CourseModule.course_id == Course.id, CourseModule.status == "Active", CourseModule.scorm_package_id.is_not(None)
    ).correlate(Course)
    stmt = (
        select(Course, active_modules.label("module_count"), (Course.scorm_package_id.is_not(None) | scorm_module).label("has_scorm"))
        .join(TenantCourse, and_(TenantCourse.course_id == Course.id, TenantCourse.tenant_id == tenant_id))
    )
    return stmt.where(Course.status == status) if status else stmt


def list_assigned(
    db: Session, tenant_id: int, created_only: bool = False, status: str | None = "Active"
) -> list[tuple[Course, int, bool]]:
    """(course, active module count, has SCORM) of the courses assigned to the tenant, by name. `status` is "Active"
    (the default, what learners see), "Inactive", or None for both. `created_only` narrows it to the courses this
    tenant authored itself (see services/authoring.py)."""
    stmt = _course_query(tenant_id, status)
    if created_only:
        stmt = stmt.where(Course.is_tenant_creation.is_(True), Course.tenant_creator_id == tenant_id)
    return [tuple(r) for r in db.execute(stmt.order_by(Course.name)).all()]


def get_assigned(db: Session, tenant_id: int, course_id: int, include_inactive: bool = False) -> tuple[Course, int, bool] | None:
    row = db.execute(_course_query(tenant_id, None if include_inactive else "Active").where(Course.id == course_id)).first()
    return tuple(row) if row else None


def modules_of(db: Session, course_ids: list[int], active_only: bool = True) -> dict[int, list[CourseModule]]:
    out: dict[int, list[CourseModule]] = {cid: [] for cid in course_ids}
    if not course_ids:
        return out
    stmt = select(CourseModule).where(CourseModule.course_id.in_(course_ids))
    if active_only:
        stmt = stmt.where(CourseModule.status == "Active")
    for m in db.scalars(stmt.order_by(CourseModule.order, CourseModule.id)):
        out[m.course_id].append(m)
    return out


def active_modules(db: Session, course_ids: list[int]) -> dict[int, list[CourseModule]]:
    return modules_of(db, course_ids, active_only=True)


def quiz_questions(db: Session, course_id: int) -> list[QuizQuestion]:
    return list(db.scalars(select(QuizQuestion).where(QuizQuestion.course_id == course_id).order_by(QuizQuestion.id)))


def quiz_question_counts(db: Session, course_ids: list[int]) -> dict[int, int]:
    """{course_id: number of quiz questions} for several courses in one query; a course without questions is absent."""
    if not course_ids:
        return {}
    rows = db.execute(
        select(QuizQuestion.course_id, func.count()).where(QuizQuestion.course_id.in_(course_ids)).group_by(QuizQuestion.course_id)
    ).all()
    return {int(cid): int(n) for cid, n in rows}


def scorm_packages(db: Session, package_ids: set) -> dict:
    if not package_ids:
        return {}
    return {p.id: p for p in db.scalars(select(ScormPackage).where(ScormPackage.id.in_(package_ids)))}
