"""Learner-side queries: My Learning rows, certificates, quiz attempts, course feedback."""
from __future__ import annotations

from sqlalchemy import exists, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..models import (
    Course, CourseModule, Batch, CourseFeedback, Enrollment, LmsCertificate, ModuleProgress, QuizAttempt,
)
from ..core.utils import utcnow


def my_learning_rows(db: Session, tenant_id: int, user_id: int):
    feedback_done = exists().where(CourseFeedback.enrollment_id == Enrollment.id).correlate(Enrollment)
    return db.execute(
        select(
            Enrollment, Course.name, Course.category, Course.duration_hours, Course.cover_image, Batch.name.label("batch_name"), Batch.start_date,
            Batch.end_date, Batch.due_date, LmsCertificate.id.label("cert_id"), LmsCertificate.number.label("cert_no"),
            feedback_done.label("feedback_done"), Course.pass_score,
        )
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(
            Batch,
            (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id),
        )
        .outerjoin(LmsCertificate, (LmsCertificate.enrollment_id == Enrollment.id) & (LmsCertificate.is_active.is_(True)))
        .where(Enrollment.tenant_id == tenant_id, Enrollment.user_id == user_id, Enrollment.is_active.is_(True))
        .order_by(Enrollment.id.desc())
    ).all()


def tenant_certificate(db: Session, tenant_id: int, certificate_id: int) -> LmsCertificate | None:
    return db.scalars(
        select(LmsCertificate).where(
            LmsCertificate.id == certificate_id, LmsCertificate.tenant_id == tenant_id, LmsCertificate.is_active.is_(True)
        )
    ).first()


def add_quiz_attempt(db: Session, attempt: QuizAttempt) -> None:
    """Insert a quiz attempt. The caller flushes at once, so the (enrollment, attempt_no) unique constraint is checked
    there (IntegrityError on a race)."""
    db.add(attempt)


def feedback_exists(db: Session, enrollment_id: int) -> bool:
    return db.scalar(select(CourseFeedback.id).where(CourseFeedback.enrollment_id == enrollment_id)) is not None


def add_feedback(db: Session, feedback: CourseFeedback) -> None:
    db.add(feedback)


def lock_own_enrollment(db: Session, tenant_id: int, user_id: int, enrollment_id: int) -> Enrollment:
    return db.scalars(
        select(Enrollment)
        .where(Enrollment.id == enrollment_id, Enrollment.tenant_id == tenant_id, Enrollment.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()


# ---------------------------------------------------------------------------------------- module progress
def course_active_modules(db: Session, course_id: int) -> list[CourseModule]:
    return list(
        db.scalars(
            select(CourseModule).where(CourseModule.course_id == course_id, CourseModule.status == "Active")
            .order_by(CourseModule.order, CourseModule.id)
        )
    )


def course_module(db: Session, course_id: int, module_id: int) -> CourseModule | None:
    """The module, only if it is an Active module of this course."""
    return db.scalars(
        select(CourseModule).where(CourseModule.id == module_id, CourseModule.course_id == course_id, CourseModule.status == "Active")
    ).first()


def get_module_progress(db: Session, enrollment_id: int, module_id: int) -> ModuleProgress | None:
    return db.scalars(
        select(ModuleProgress).where(
            ModuleProgress.enrollment_id == enrollment_id, ModuleProgress.module_id == module_id, ModuleProgress.is_active.is_(True)
        )
    ).first()


def module_progress_rows(db: Session, enrollment_id: int) -> list[ModuleProgress]:
    return list(
        db.scalars(
            select(ModuleProgress).where(ModuleProgress.enrollment_id == enrollment_id, ModuleProgress.is_active.is_(True))
        )
    )


def upsert_module_progress(db: Session, enrollment: Enrollment, module_id: int, actor_id: int) -> ModuleProgress:
    """The (enrolment, module) row, created with a NULL status when absent. The caller holds the enrolment lock
    (`lock_own_enrollment`), so concurrent writers of one learner are serialised; ON CONFLICT is the backstop."""
    now = utcnow()
    db.execute(
        pg_insert(ModuleProgress.__table__)
        .values(
            tenant_id=enrollment.tenant_id, enrollment_id=enrollment.id, module_id=module_id, is_active=True,
            created_at=now, modified_at=now, created_by=actor_id, updated_by=actor_id,
        )
        .on_conflict_do_nothing(index_elements=["enrollment_id", "module_id"])
    )
    return db.scalars(
        select(ModuleProgress)
        .where(ModuleProgress.enrollment_id == enrollment.id, ModuleProgress.module_id == module_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).one()
