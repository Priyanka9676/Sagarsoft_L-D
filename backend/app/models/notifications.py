"""Notifications: the per-type configuration (templates), the delivery history, the in-app inbox and course announcements.

DDL for an existing database: sql_change_scripts/03-12-2026/lms_notifications.sql (a new database gets these tables from
`python -m app.setup_db`).
"""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger, Boolean, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, String, Text, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core.config import get_settings
from ..core.utils import utcnow
from ..core import enums
from ..core.database import LmsBase, kfk
from .identity import _SCHEMA, lfk

_ACTIVE = dict(default=True, server_default=text("true"))
_K = get_settings().db_schema


class NotificationTemplate(LmsBase):
    """One notification type of a tenant: its e-mail and in-app texts and how it is delivered.

    tenant_id NULL = the default row; a tenant row overrides it as a whole. `is_active` is the type's master switch. A NULL
    in-app text or delivery column means "the built-in default" (services/notifications/catalog.py), so defaults can
    improve without touching rows an admin never changed."""
    __tablename__ = "notification_templates"
    __table_args__ = (
        Index(
            "ux_tpl_tenant", "tenant_id", "template_key", unique=True,
            postgresql_where=text("tenant_id IS NOT NULL"), sqlite_where=text("tenant_id IS NOT NULL"),
        ),
        Index(
            "ux_tpl_default", "template_key", unique=True,
            postgresql_where=text("tenant_id IS NULL"), sqlite_where=text("tenant_id IS NULL"),
        ),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int | None] = mapped_column(ForeignKey(kfk("tenants.id")), nullable=True)
    template_key: Mapped[str] = mapped_column(String(60))  # a NotificationEvent value
    name: Mapped[str] = mapped_column(String(120))
    subject: Mapped[str] = mapped_column(String(300))  # e-mail subject (plain text)
    body_html: Mapped[str] = mapped_column(Text)  # e-mail body
    inapp_title: Mapped[str | None] = mapped_column(String(200), nullable=True)  # plain text
    inapp_body: Mapped[str | None] = mapped_column(Text, nullable=True)  # plain text
    email_enabled: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    inapp_enabled: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    recipient_groups: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)  # RecipientGroup values
    reminder_days: Mapped[list[int] | None] = mapped_column(JSONB, nullable=True)  # days before the date (reminder types)
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)


class NotificationLog(LmsBase):
    """The notification history: one row per recipient and channel.

    E-mail rows are written as `pending` in the same transaction as the event that caused them and sent after it commits
    (services/notifications/delivery.py), so an event that rolls back never mails anyone. The message body is NOT stored:
    `context` keeps only the placeholder values it is rendered from, which is what a resend needs. `dedupe_key` makes a
    scheduled reminder go out once per recipient and channel however often the scheduler runs."""
    __tablename__ = "notification_log"
    __table_args__ = (
        Index("ix_notif_tenant_sent", "tenant_id", "sent_at"),
        Index("ix_notif_recipient", "tenant_id", "recipient_user_id"),
        Index(
            "ux_notif_dedupe", "tenant_id", "recipient_user_id", "channel", "dedupe_key", unique=True,
            postgresql_where=text("dedupe_key IS NOT NULL"), sqlite_where=text("dedupe_key IS NOT NULL"),
        ),
        Index(
            "ix_notif_pending", "status", "modified_at",
            postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'"),
        ),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    event_type: Mapped[str | None] = mapped_column(String(60), nullable=True)
    template_key: Mapped[str | None] = mapped_column(String(60), nullable=True)
    channel: Mapped[enums.NotificationChannel] = mapped_column(
        enums.enum_column(enums.NotificationChannel, 10), default=enums.NotificationChannel.EMAIL, server_default="email"
    )
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    recipient_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    notification_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # the inbox row (in-app channel)
    to_addrs: Mapped[str | None] = mapped_column(Text, nullable=True)
    cc_addrs: Mapped[str | None] = mapped_column(Text, nullable=True)
    subject: Mapped[str | None] = mapped_column(String(300), nullable=True)  # e-mail subject / in-app title
    provider: Mapped[str | None] = mapped_column(String(20), nullable=True)
    status: Mapped[enums.NotificationStatus] = mapped_column(enums.enum_column(enums.NotificationStatus, 25))
    error_message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(160), nullable=True)
    context: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)  # queued, then the moment it was sent


class UserNotification(LmsBase):
    """One in-app notification in a user's inbox. `is_active` false = dismissed by the user (or withdrawn)."""
    __tablename__ = "user_notifications"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "user_id"], [lfk("users.tenant_id"), lfk("users.id")], ondelete="CASCADE"),
        Index("ix_unotif_user_time", "tenant_id", "user_id", "created_at"),
        Index(
            "ix_unotif_user_unread", "tenant_id", "user_id",
            postgresql_where=text("is_read = false AND is_active = true"), sqlite_where=text("is_read = 0 AND is_active = 1"),
        ),
        Index("ix_unotif_entity", "tenant_id", "entity_type", "entity_id"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(Integer)
    user_id: Mapped[int] = mapped_column(BigInteger)
    event_type: Mapped[str] = mapped_column(String(60))
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(300), nullable=True)  # a path of the web app, e.g. /my-learning/42
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)


class CourseAnnouncement(LmsBase):
    """An announcement posted to the learners of a course (or of one batch of it). The learners get it as a
    `course_announcement` notification; withdrawing it removes it from their inboxes."""
    __tablename__ = "course_announcements"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "course_id"], [f"{_K}.tenant_courses.tenant_id", f"{_K}.tenant_courses.course_id"]),
        Index("ix_announce_course", "tenant_id", "course_id", "created_at"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(Integer)
    course_id: Mapped[int] = mapped_column(Integer)
    batch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)  # NULL = every batch
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    recipient_count: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)  # false = withdrawn
