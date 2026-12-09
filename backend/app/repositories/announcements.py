"""lms.course_announcements queries (tenant-scoped)."""
from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Course, Batch, CourseAnnouncement, LmsUser


def add(db: Session, announcement: CourseAnnouncement) -> None:
    db.add(announcement)


def _query(tenant_id: int):
    """(announcement, course name, poster's name)."""
    return (
        select(CourseAnnouncement, Course.name, LmsUser.name)
        .join(Course, Course.id == CourseAnnouncement.course_id)
        .outerjoin(
            LmsUser, (LmsUser.tenant_id == CourseAnnouncement.tenant_id) & (LmsUser.id == CourseAnnouncement.created_by)
        )
        .where(CourseAnnouncement.tenant_id == tenant_id)
    )


def page(
    db: Session, tenant_id: int, *, course_id: int | None, include_withdrawn: bool, limit: int, offset: int,
):
    stmt = _query(tenant_id)
    if course_id is not None:
        stmt = stmt.where(CourseAnnouncement.course_id == course_id)
    if not include_withdrawn:
        stmt = stmt.where(CourseAnnouncement.is_active.is_(True))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(CourseAnnouncement.created_at.desc(), CourseAnnouncement.id.desc()).limit(limit).offset(offset)
    ).all()
    return rows, total


def get(db: Session, tenant_id: int, announcement_id: int):
    return db.execute(_query(tenant_id).where(CourseAnnouncement.id == announcement_id)).first()


def batch_names(db: Session, tenant_id: int, batch_ids) -> dict[uuid.UUID, str]:
    ids = {b for b in batch_ids if b is not None}
    if not ids:
        return {}
    rows = db.execute(
        select(Batch.batch_id, func.min(Batch.name)).where(Batch.tenant_id == tenant_id, Batch.batch_id.in_(list(ids)))
        .group_by(Batch.batch_id)
    )
    return {b: n for b, n in rows}
