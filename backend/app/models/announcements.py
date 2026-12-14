"""Course announcements. The learners get one as a notification (app/notifications).

DDL for an existing database: sql_change_scripts/03-12-2026/lms_notifications.sql (a new database gets this table from
`python -m app.setup_db`).
"""
from __future__ import annotations

import uuid

from sqlalchemy import BigInteger, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import AuditedBase


class CourseAnnouncement(AuditedBase):
    """An announcement posted to the learners of a course (or of one batch of it). The learners get it as a
    `course_announcement` notification; withdrawing it removes it from their inboxes."""
    __tablename__ = "course_announcements"
    __table_args__ = (
        Index("ix_announce_course", "course_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"))
    batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)  # NULL = every batch
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    recipient_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
