"""course_announcements queries."""
from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Course, Batch, CourseAnnouncement, LmsUser


def add(db: Session, announcement: CourseAnnouncement) -> None:
    db.add(announcement)


def _query():
    """(announcement, course name, poster's name)."""
    return (
        select(CourseAnnouncement, Course.name, LmsUser.name)
        .join(Course, Course.id == CourseAnnouncement.course_id)
        .outerjoin(LmsUser, LmsUser.id == CourseAnnouncement.created_by)
    )


def page(
    db: Session, *, course_id: int | None, include_withdrawn: bool, limit: int, offset: int,
):
    stmt = _query()
    if course_id is not None:
        stmt = stmt.where(CourseAnnouncement.course_id == course_id)
    if not include_withdrawn:
        stmt = stmt.where(CourseAnnouncement.is_active.is_(True))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(CourseAnnouncement.created_at.desc(), CourseAnnouncement.id.desc()).limit(limit).offset(offset)
    ).all()
    return rows, total


def get(db: Session, announcement_id: int):
    return db.execute(_query().where(CourseAnnouncement.id == announcement_id)).first()


def batch_names(db: Session, batch_ids) -> dict[uuid.UUID, str]:
    ids = {b for b in batch_ids if b is not None}
    if not ids:
        return {}
    rows = db.execute(
        select(Batch.batch_id, func.min(Batch.name)).where(Batch.batch_id.in_(list(ids)))
        .group_by(Batch.batch_id)
    )
    return {b: n for b, n in rows}
