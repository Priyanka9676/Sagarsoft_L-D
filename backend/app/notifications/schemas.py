"""Request / response bodies of the notification API (inbox, configuration, history)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from pydantic import Field, field_validator

from ..core.enums import NotificationChannel, NotificationEvent, NotificationStatus, RecipientGroup
from ..schemas.common import CamelModel, DateRange, UtcDateTime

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
    """One notification type as it applies here: what it is, its texts and how it is delivered."""
    event_type: NotificationEvent
    name: str
    description: str
    trigger: Literal["automatic", "scheduled", "manual"]
    template_id: int | None = None  # the row in effect (legacy /templates routes); None = built-in defaults only
    is_customized: bool  # something was changed (reset brings back the defaults)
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
    email_notifications: bool  # False = in-app only (no e-mail channel at all)
    email_configured: bool  # False: e-mails are recorded as skipped until Email Settings are complete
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


# ------------------------------------------------------------------------------------------ e-mail settings
_ADDRESS = r"^$|^[^@\s<>,;\"]+@[^@\s<>,;\"]+\.[^@\s<>,;\"]+$"


class EmailSettingsOut(CamelModel):
    """The saved settings (before the first save: the server's). The key and password are never sent back."""
    saved: bool
    provider: Literal["brevo", "smtp"]
    has_brevo_api_key: bool
    sender_email: str
    sender_name: str
    smtp_host: str
    smtp_port: int
    smtp_username: str
    has_smtp_password: bool
    smtp_from: str
    smtp_starttls: bool
    email_on: bool  # False: notifications are in-app only
    configured: bool  # the settings in effect are complete enough to send


class EmailSettingsIn(CamelModel):
    """Saves the chosen provider's fields. An empty key or password keeps the stored one."""
    provider: Literal["brevo", "smtp"]
    brevo_api_key: str = Field("", max_length=300)
    sender_email: str = Field("", max_length=254, pattern=_ADDRESS)
    sender_name: str = Field("", max_length=120, pattern=r"^[^\r\n]*$")
    smtp_host: str = Field("", max_length=253, pattern=r"^[A-Za-z0-9._\-]*$")
    smtp_port: int = Field(587, ge=1, le=65535)
    smtp_username: str = Field("", max_length=254, pattern=r"^\S*$")
    smtp_password: str = Field("", max_length=300)
    smtp_from: str = Field("", max_length=254, pattern=_ADDRESS)
    smtp_starttls: bool = True


class EmailTestIn(CamelModel):
    to: str = Field(min_length=3, max_length=254, pattern=_ADDRESS)


class EmailTestOut(CamelModel):
    status: str  # sent / failed / skipped_not_configured
    error: str | None = None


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


# The Notification history filters (a query dependency, not a request body).
@dataclass
class LogFilter:
    event_type: str | None = None
    status: NotificationStatus | None = None
    channel: NotificationChannel | None = None
    recipient_user_id: int | None = None
    q: str | None = None
    date_range: DateRange = field(default_factory=DateRange)
