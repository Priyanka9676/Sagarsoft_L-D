"""The calendar: training sessions, live classes, examinations and assignment deadlines that instructors and administrators
schedule for a course (or one batch of it). Course completion deadlines are not stored here: the calendar reads them from
the batches (services/calendar.py).

DDL for an existing database: sql_change_scripts/04-12-2026/lms_calendar.sql (a new database gets the table from
`python -m app.setup_db`).
"""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core import enums
from ..core.database import AuditedBase


class CalendarEvent(AuditedBase):
    """One event. Times are naive UTC like every DateTime column; each user sees them in their own time zone. A deadline
    (`ends_at` NULL) is a moment; every other type is a span. Cancelling keeps the row (status `cancelled`) so the
    learners still see what was called off; rescheduling keeps the start it moved from."""
    __tablename__ = "calendar_events"
    __table_args__ = (
        CheckConstraint("ends_at IS NULL OR ends_at > starts_at", name="ck_calendar_events_span"),
        Index("ix_calendar_start", "starts_at"),
        Index("ix_calendar_course", "course_id", "starts_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"))
    batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)  # NULL = every batch
    event_type: Mapped[enums.CalendarEventType] = mapped_column(enums.enum_column(enums.CalendarEventType, 30))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    location: Mapped[str | None] = mapped_column(String(200), nullable=True)
    meeting_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    status: Mapped[enums.CalendarEventStatus] = mapped_column(
        enums.enum_column(enums.CalendarEventStatus, 12), default=enums.CalendarEventStatus.SCHEDULED,
        server_default="scheduled",
    )
    reschedule_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    previous_starts_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)  # before the last reschedule
    cancel_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cancelled_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
