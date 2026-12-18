"""Announcements. The people they are for get one as a notification (app/notifications).

DDL for an existing database: sql_change_scripts/03-12-2026/lms_notifications.sql, then
sql_change_scripts/17-12-2026/announcement_audiences.sql (a new database gets this table from `python -m app.setup_db`).
"""
from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import BigInteger, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import AuditedBase


class CourseAnnouncement(AuditedBase):
    """An announcement posted to an audience: everyone, one or more roles (narrowed by department / location), the
    learners of a course (or of one batch of it) or chosen people. The recipients get it as a `course_announcement`
    notification; withdrawing it removes it from their inboxes. (The table keeps its first name, course_announcements.)"""
    __tablename__ = "course_announcements"
    __table_args__ = (
        Index("ix_announce_course", "course_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    course_id: Mapped[int | None] = mapped_column(ForeignKey("courses.id"), nullable=True)  # only for audience "course"
    batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)  # NULL = every batch
    audience_type: Mapped[str] = mapped_column(String(20), default="course", server_default="course")  # all | roles | course | people
    # what the audience was narrowed to: {"roles": [...], "departments": [...], "locations": [...], "userIds": [...]}
    audience: Mapped[Any | None] = mapped_column(JSONB, nullable=True)
    audience_label: Mapped[str] = mapped_column(String(300), default="", server_default="")  # "Managers · Pune", as listed
    priority: Mapped[str] = mapped_column(String(10), default="normal", server_default="normal")  # normal | important
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    recipient_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
