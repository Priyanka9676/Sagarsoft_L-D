"""Enrolment queries for the admin list/get use cases."""
from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..models import Course, Batch, Enrollment, LmsCertificate, LmsUser
from ..core.enums import EnrollmentStatus


def insert_new(
    db: Session, tenant_id: int, course_id: int, batch_id: uuid.UUID | None, user_ids: list[int], actor_id: int | None,
    now,
) -> list[int]:
    """INSERT ... ON CONFLICT (tenant_id, user_id, course_id, batch_id) DO NOTHING; returns the user ids that got a NEW
    row. A learner can hold one enrolment per batch, so the same course in a new batch is a new row."""
    t = Enrollment.__table__
    stmt = (
        pg_insert(t)
        .values(
            [
                {
                    "tenant_id": tenant_id, "user_id": uid, "course_id": course_id, "batch_id": batch_id,
                    "status": EnrollmentStatus.ENROLLED.value, "progress_pct": 0, "is_active": True,
                    "created_at": now, "modified_at": now, "created_by": actor_id, "updated_by": actor_id,
                }
                for uid in user_ids
            ]
        )
        .on_conflict_do_nothing(index_elements=["tenant_id", "user_id", "course_id", "batch_id"])
        .returning(t.c.user_id)
    )
    return [row[0] for row in db.execute(stmt)]


def inactive_for_users(
    db: Session, tenant_id: int, course_id: int, batch_id: uuid.UUID | None, user_ids: list[int]
) -> list[Enrollment]:
    """The deactivated enrolments of these users on the course in this very batch (approving it again brings them back).
    Enrolments of earlier batches are history and stay as they are."""
    return list(
        db.scalars(
            select(Enrollment).where(
                Enrollment.tenant_id == tenant_id, Enrollment.course_id == course_id, Enrollment.user_id.in_(user_ids),
                Enrollment.batch_id == batch_id, Enrollment.is_active.is_(False),
            )
        )
    )


def _base_query(tenant_id: int):
    return (
        select(
            Enrollment, LmsUser.name, LmsUser.employee_code, Course.name.label("course_name"), Batch.name.label("batch_name"),
            Batch.end_date, Batch.due_date, LmsCertificate.id.label("certificate_id"), Course.pass_score,
        )
        .join(LmsUser, (LmsUser.tenant_id == Enrollment.tenant_id) & (LmsUser.id == Enrollment.user_id))
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(
            Batch,
            (Batch.tenant_id == Enrollment.tenant_id) & (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id),
        )
        .outerjoin(LmsCertificate, (LmsCertificate.enrollment_id == Enrollment.id) & (LmsCertificate.is_active.is_(True)))
        .where(Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True))
    )


def list_rows(
    db: Session, tenant_id: int, *, course_id: int | None, batch_id: uuid.UUID | None, user_id: int | None,
    status: EnrollmentStatus | None, limit: int, offset: int,
):
    stmt = _base_query(tenant_id)
    if course_id is not None:
        stmt = stmt.where(Enrollment.course_id == course_id)
    if batch_id is not None:
        stmt = stmt.where(Enrollment.batch_id == batch_id)
    if user_id is not None:
        stmt = stmt.where(Enrollment.user_id == user_id)
    if status is not None:
        stmt = stmt.where(Enrollment.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.execute(stmt.order_by(Enrollment.id.desc()).limit(limit).offset(offset)).all()
    return rows, total


def status_counts(db: Session, tenant_id: int) -> tuple[int, int, int, int]:
    """(total, enrolled, in_progress, completed) over the tenant's active enrolments."""
    S = Enrollment.status
    return tuple(
        db.execute(
            select(
                func.count(Enrollment.id),
                func.count(Enrollment.id).filter(S == EnrollmentStatus.ENROLLED),
                func.count(Enrollment.id).filter(S == EnrollmentStatus.IN_PROGRESS),
                func.count(Enrollment.id).filter(S == EnrollmentStatus.COMPLETED),
            ).where(Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True))
        ).one()
    )


def get_row(db: Session, tenant_id: int, enrollment_id: int, *, owner_user_id: int | None = None):
    stmt = _base_query(tenant_id).where(Enrollment.id == enrollment_id)
    if owner_user_id is not None:
        stmt = stmt.where(Enrollment.user_id == owner_user_id)
    return db.execute(stmt).first()
