"""Queries behind SCORM delivery (launch, cookie grant, player menu)."""
from __future__ import annotations

from sqlalchemy import exists, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..models import Course, CourseModule, ScormPackage, Tenant, TenantCourse, Enrollment, LmsScormProgress, LmsUser


def active_module(db: Session, course_id: int, module_id: int) -> CourseModule | None:
    return db.scalars(
        select(CourseModule).where(CourseModule.id == module_id, CourseModule.course_id == course_id, CourseModule.status == "Active")
    ).first()


def scorm_package(db: Session, package_id: str) -> ScormPackage | None:
    return db.get(ScormPackage, package_id)


def grant_row(db: Session, *, course_id: int, user_id: int, tenant_id: int, epoch: int, enrollment_id: int, package_id: str):
    """(LmsUser, Enrollment, Course, ScormPackage) when the launch grant still holds: user active with the same token
    epoch, tenant Active, enrolment active for this course, course assigned + Active, package belongs to the course."""
    module_of_package = exists().where(
        CourseModule.course_id == Course.id, CourseModule.status == "Active", CourseModule.scorm_package_id == ScormPackage.id
    )
    return db.execute(
        select(LmsUser, Enrollment, Course, ScormPackage)
        .select_from(LmsUser)
        .join(Tenant, Tenant.id == LmsUser.tenant_id)
        .join(Enrollment, (Enrollment.tenant_id == LmsUser.tenant_id) & (Enrollment.user_id == LmsUser.id))
        .join(TenantCourse, (TenantCourse.tenant_id == Enrollment.tenant_id) & (TenantCourse.course_id == Enrollment.course_id))
        .join(Course, Course.id == Enrollment.course_id)
        .join(ScormPackage, ScormPackage.id == package_id)
        .where(
            LmsUser.id == user_id, LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True),
            LmsUser.token_epoch == epoch, Tenant.status == "Active",
            Enrollment.id == enrollment_id, Enrollment.course_id == course_id, Enrollment.is_active.is_(True),
            Course.status == "Active", or_(Course.scorm_package_id == ScormPackage.id, module_of_package),
        )
    ).first()


def preview_grant_row(db: Session, *, course_id: int, user_id: int, tenant_id: int, epoch: int, package_id: str):
    """(LmsUser, Course, ScormPackage) when a preview grant still holds: user active with the same token epoch, tenant
    Active, course assigned to the tenant + Active, package belongs to the course. No enrolment is involved."""
    module_of_package = exists().where(
        CourseModule.course_id == Course.id, CourseModule.status == "Active", CourseModule.scorm_package_id == ScormPackage.id
    )
    return db.execute(
        select(LmsUser, Course, ScormPackage)
        .select_from(LmsUser)
        .join(Tenant, Tenant.id == LmsUser.tenant_id)
        .join(TenantCourse, (TenantCourse.tenant_id == LmsUser.tenant_id) & (TenantCourse.course_id == course_id))
        .join(Course, Course.id == course_id)
        .join(ScormPackage, ScormPackage.id == package_id)
        .where(
            LmsUser.id == user_id, LmsUser.tenant_id == tenant_id, LmsUser.is_active.is_(True),
            LmsUser.token_epoch == epoch, Tenant.status == "Active",
            Course.status == "Active", or_(Course.scorm_package_id == ScormPackage.id, module_of_package),
        )
    ).first()


def module_package_ids(db: Session, course_id: int) -> list[str]:
    """SCORM package ids of the course's Active modules, in module order (may repeat across modules)."""
    return list(
        db.scalars(
            select(CourseModule.scorm_package_id).where(
                CourseModule.course_id == course_id, CourseModule.status == "Active", CourseModule.scorm_package_id.is_not(None)
            ).order_by(CourseModule.order, CourseModule.id)
        )
    )


def scorm_packages_by_ids(db: Session, package_ids: list[str]) -> dict[str, ScormPackage]:
    return {p.id: p for p in db.scalars(select(ScormPackage).where(ScormPackage.id.in_(package_ids)))}


def active_progress_row(db: Session, enrollment_id: int, package_id: str, sco_id: str) -> LmsScormProgress | None:
    return db.scalars(
        select(LmsScormProgress).where(
            LmsScormProgress.enrollment_id == enrollment_id, LmsScormProgress.package_id == package_id,
            LmsScormProgress.sco_id == sco_id, LmsScormProgress.is_active.is_(True),
        )
    ).first()


def locked_progress_row(db: Session, enrollment_id: int, package_id: str, sco_id: str) -> LmsScormProgress | None:
    """The row (active or not) with `SELECT ... FOR UPDATE`; the caller already holds the enrolment lock."""
    return db.scalars(
        select(LmsScormProgress).where(
            LmsScormProgress.enrollment_id == enrollment_id, LmsScormProgress.package_id == package_id,
            LmsScormProgress.sco_id == sco_id,
        ).with_for_update()
    ).first()


def insert_progress_if_absent(db: Session, values: dict) -> None:
    """INSERT ... ON CONFLICT (enrollment_id, package_id, sco_id) DO NOTHING."""
    db.execute(
        pg_insert(LmsScormProgress.__table__).values(**values).on_conflict_do_nothing(
            index_elements=["enrollment_id", "package_id", "sco_id"]
        )
    )


def active_progress_rows(db: Session, enrollment_id: int) -> list[LmsScormProgress]:
    """Every active SCORM progress row of the enrolment, across packages."""
    return list(
        db.scalars(
            select(LmsScormProgress).where(LmsScormProgress.enrollment_id == enrollment_id, LmsScormProgress.is_active.is_(True))
        )
    )


def progress_by_sco(db: Session, enrollment_id: int, package_id: str) -> dict[str, LmsScormProgress]:
    return {
        r.sco_id: r
        for r in db.scalars(
            select(LmsScormProgress).where(LmsScormProgress.enrollment_id == enrollment_id, LmsScormProgress.package_id == package_id)
        )
    }


def progress_rows_by_package(db: Session, enrollment_id: int, package_ids: list[str]) -> dict[str, list[LmsScormProgress]]:
    """`progress_by_sco` for several packages in one query: every row (active or not) grouped by package id."""
    out: dict[str, list[LmsScormProgress]] = {pid: [] for pid in package_ids}
    if not package_ids:
        return out
    for r in db.scalars(
        select(LmsScormProgress).where(LmsScormProgress.enrollment_id == enrollment_id, LmsScormProgress.package_id.in_(package_ids))
    ):
        out[r.package_id].append(r)
    return out


def tenant_domain(db: Session, tenant_id: int) -> str | None:
    """The domain (`host[:port]`) the tenant's LMS is served from, if it has one."""
    return db.scalar(select(Tenant.domain).where(Tenant.id == tenant_id))
