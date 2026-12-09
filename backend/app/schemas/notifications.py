"""Request / response bodies of the notification API (inbox, configuration, history) and of course announcements."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Literal

from pydantic import Field, field_validator

from ..core.enums import NotificationChannel, NotificationEvent, NotificationStatus, RecipientGroup
from .common import CamelModel, DateRange, UtcDateTime

# ----------------------------------------------------------------------------------------------- inbox
class InboxItemOut(CamelModel):
    id: int
    event_type: str
    event_name: str
    title: str
    message: str
    link: str | None = None
    entity_type: str | None = None
    entity_id: str | None = None
    is_read: bool
    read_at: UtcDateTime | None = None
    created_at: UtcDateTime


class InboxPageOut(CamelModel):
    items: list[InboxItemOut]
    total: int
    page: int
    page_size: int
    unread_count: int


class UnreadCountOut(CamelModel):
    unread_count: int


class ReadStateIn(CamelModel):
    is_read: bool


class UpdatedCountOut(CamelModel):
    updated: int
    unread_count: int


# ----------------------------------------------------------------------------------------- configuration
class RecipientGroupOut(CamelModel):
    code: RecipientGroup
    name: str
    description: str


class NotificationTypeOut(CamelModel):
    """One notification type as it applies to the tenant: what it is, its texts and how it is delivered."""
    event_type: NotificationEvent
    name: str
    description: str
    trigger: Literal["automatic", "scheduled", "manual"]
    template_id: int | None = None  # the row in effect (legacy /templates routes); None = built-in defaults only
    is_customized: bool  # the tenant changed something (reset brings back the defaults)
    is_enabled: bool
    email_enabled: bool
    inapp_enabled: bool
    recipient_groups: list[RecipientGroup]
    allowed_recipient_groups: list[RecipientGroup]
    supports_reminders: bool
    reminder_days: list[int]  # days before the date; empty unless supports_reminders
    subject: str
    body_html: str
    inapp_title: str
    inapp_body: str
    placeholders: list[str]


class NotificationConfigOut(CamelModel):
    types: list[NotificationTypeOut]
    recipient_groups: list[RecipientGroupOut]
    email_notifications: bool  # KANVAS_LMS_EMAIL_NOTIFICATIONS: False = in-app only (no e-mail channel at all)
    email_configured: bool  # False: e-mails are recorded as skipped until KANVAS_LMS_SMTP_HOST is set
    max_reminders: int
    max_reminder_days: int


class NotificationTypeIn(CamelModel):
    """A partial update: only the fields sent change."""
    is_enabled: bool | None = None
    email_enabled: bool | None = None
    inapp_enabled: bool | None = None
    recipient_groups: list[RecipientGroup] | None = Field(None, max_length=4)
    reminder_days: list[int] | None = Field(None, max_length=5)
    subject: str | None = Field(None, min_length=1, max_length=300)
    body_html: str | None = Field(None, min_length=1, max_length=50000)
    inapp_title: str | None = Field(None, min_length=1, max_length=200)
    inapp_body: str | None = Field(None, min_length=1, max_length=2000)

    @field_validator("reminder_days")
    @classmethod
    def _days(cls, v: list[int] | None) -> list[int] | None:
        if v is None:
            return v
        if any(d < 0 or d > 90 for d in v):
            raise ValueError("Reminder days must be between 0 and 90")
        if len(set(v)) != len(v):
            raise ValueError("Reminder days must not repeat")
        return sorted(v, reverse=True)


class NotificationPreviewIn(CamelModel):
    """Texts to preview instead of the saved ones (any left out: the saved one)."""
    subject: str | None = Field(None, min_length=1, max_length=300)
    body_html: str | None = Field(None, min_length=1, max_length=50000)
    inapp_title: str | None = Field(None, min_length=1, max_length=200)
    inapp_body: str | None = Field(None, min_length=1, max_length=2000)


class NotificationPreviewOut(CamelModel):
    subject: str
    html: str
    inapp_title: str
    inapp_body: str


class TestSendOut(CamelModel):
    in_app: bool  # an in-app notification was added to your inbox
    email_status: str  # sent / failed / skipped_no_recipient / skipped_not_configured
    email_error: str | None = None
    to_addr: str | None = None


# ----------------------------------------------------------------------------------------------- history
class NotificationLogOut(CamelModel):
    id: int
    event_type: str | None = None
    event_name: str | None = None
    template_key: str | None = None
    channel: NotificationChannel
    entity_type: str | None = None
    entity_id: int | None = None
    recipient_user_id: int | None = None
    recipient_name: str | None = None
    recipient: str | None = None  # the e-mail address (to_addrs), else the recipient's name
    to_addrs: str | None = None
    cc_addrs: str | None = None
    subject: str | None = None  # e-mail subject / in-app title
    provider: str | None = None
    status: str
    error_message: str | None = None
    attempts: int = 0
    read_at: UtcDateTime | None = None  # in-app: when the recipient read it (None: unread)
    can_resend: bool = False
    sent_at: UtcDateTime
    created_at: UtcDateTime  # = sent_at (the UI reads createdAt)


class LogCountOut(CamelModel):
    channel: NotificationChannel
    status: str
    count: int


class LogSummaryOut(CamelModel):
    total: int
    sent: int
    pending: int
    failed: int
    skipped: int
    in_app_read: int
    in_app_unread: int
    by_channel_and_status: list[LogCountOut]


# ------------------------------------------------------------------------------------------ announcements
class AnnouncementIn(CamelModel):
    course_id: int
    batch_id: uuid.UUID | None = None  # None: every learner of the course
    title: str = Field(min_length=3, max_length=200)
    message: str = Field(min_length=1, max_length=5000)

    @field_validator("title", "message")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Must not be blank")
        return v


class AnnouncementOut(CamelModel):
    id: int
    course_id: int
    course_name: str
    batch_id: uuid.UUID | None = None
    batch_name: str | None = None
    title: str
    message: str
    recipient_count: int
    is_active: bool
    posted_by: int | None = None
    posted_by_name: str | None = None
    created_at: UtcDateTime


# The Notification history filters (a query dependency, not a request body).
@dataclass
class LogFilter:
    event_type: str | None = None
    status: NotificationStatus | None = None
    channel: NotificationChannel | None = None
    recipient_user_id: int | None = None
    q: str | None = None
    date_range: DateRange = field(default_factory=DateRange)
