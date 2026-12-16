"""Notifications: the per-type configuration (templates), the delivery history and the in-app inbox.

DDL for an existing database: sql_change_scripts/03-12-2026/lms_notifications.sql (a new database gets these tables from
`python -m app.setup_db`).
"""
from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from ..core.utils import utcnow
from ..core import enums
from ..core.database import AuditedBase


class NotificationTemplate(AuditedBase):
    """One notification type: its e-mail and in-app texts and how it is delivered.

    is_default true = the built-in default row; the row saved from the Admin Panel (is_default false) overrides it as a
    whole. `is_active` is the type's master switch. A NULL
    in-app text or delivery column means "the built-in default" (services/catalog.py), so defaults can
    improve without touching rows an admin never changed."""
    __tablename__ = "notification_templates"
    __table_args__ = (
        Index("ux_tpl_key", "template_key", "is_default", unique=True),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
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


class NotificationLog(AuditedBase):
    """The notification history: one row per recipient and channel.

    E-mail rows are written as `pending` in the same transaction as the event that caused them and sent after it commits
    (services/delivery.py), so an event that rolls back never mails anyone. The message body is NOT stored:
    `context` keeps only the placeholder values it is rendered from, which is what a resend needs. `dedupe_key` makes a
    scheduled reminder go out once per recipient and channel however often the scheduler runs."""
    __tablename__ = "notification_log"
    __table_args__ = (
        Index("ix_notif_sent", "sent_at"),
        Index("ix_notif_recipient", "recipient_user_id"),
        Index(
            "ux_notif_dedupe", "recipient_user_id", "channel", "dedupe_key", unique=True,
            postgresql_where=text("dedupe_key IS NOT NULL"), sqlite_where=text("dedupe_key IS NOT NULL"),
        ),
        Index(
            "ix_notif_pending", "status", "modified_at",
            postgresql_where=text("status = 'pending'"), sqlite_where=text("status = 'pending'"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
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
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)  # queued, then the moment it was sent


class UserNotification(AuditedBase):
    """One in-app notification in a user's inbox. `is_active` false = dismissed by the user (or withdrawn)."""
    __tablename__ = "user_notifications"
    __table_args__ = (
        Index("ix_unotif_user_time", "user_id", "created_at"),
        Index(
            "ix_unotif_user_unread", "user_id",
            postgresql_where=text("is_read = false AND is_active = true"), sqlite_where=text("is_read = 0 AND is_active = 1"),
        ),
        Index("ix_unotif_entity", "entity_type", "entity_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    event_type: Mapped[str] = mapped_column(String(60))
    title: Mapped[str] = mapped_column(String(200))
    message: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(300), nullable=True)  # a path of the web app, e.g. /my-learning/42
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    read_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class EmailSettings(AuditedBase):
    """Admin Panel > Email Settings: how every notification e-mail is sent. One row (id 1); without it the
    KANVAS_LMS_SMTP_* server settings apply. The API key and the password are stored encrypted (core/crypto.py)."""
    __tablename__ = "email_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    provider: Mapped[str] = mapped_column(String(10))  # "brevo" or "smtp"
    brevo_api_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    sender_email: Mapped[str | None] = mapped_column(String(254), nullable=True)  # Brevo
    sender_name: Mapped[str | None] = mapped_column(String(120), nullable=True)  # Brevo
    smtp_host: Mapped[str | None] = mapped_column(String(253), nullable=True)
    smtp_port: Mapped[int] = mapped_column(Integer, default=587, server_default=text("587"))
    smtp_username: Mapped[str | None] = mapped_column(String(254), nullable=True)
    smtp_password: Mapped[str | None] = mapped_column(Text, nullable=True)
    smtp_from: Mapped[str | None] = mapped_column(String(254), nullable=True)
    smtp_starttls: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
