"""How e-mail is sent right now: the row saved in Admin Panel > Email Settings, else the KANVAS_LMS_SMTP_* settings."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from ...core import crypto
from ...core.config import get_settings
from ...models import EmailSettings
from ..repositories import store as repo

SETTINGS_ID = 1


@dataclass(frozen=True)
class MailConfig:
    enabled: bool  # False: notifications are in-app only
    provider: str  # "smtp" or "brevo"
    host: str = ""
    port: int = 587
    username: str = ""
    password: str = ""
    starttls: bool = True
    from_addr: str = ""
    api_key: str = ""
    sender_name: str = ""

    @property
    def configured(self) -> bool:
        if self.provider == "brevo":
            return bool(self.api_key and self.from_addr)
        return bool(self.host)


def saved(db: Session) -> EmailSettings | None:
    return repo.email_settings(db, SETTINGS_ID)


def from_server() -> MailConfig:
    s = get_settings()
    return MailConfig(
        enabled=s.lms_email_notifications, provider="smtp", host=s.lms_smtp_host, port=s.lms_smtp_port,
        username=s.lms_smtp_username, password=s.lms_smtp_password, starttls=s.lms_smtp_starttls,
        from_addr=s.lms_smtp_from or s.lms_smtp_username,
    )


def current(db: Session) -> MailConfig:
    """Saving the Email Settings screen switches e-mail on, whatever KANVAS_LMS_EMAIL_NOTIFICATIONS says."""
    row = saved(db)
    if row is None:
        return from_server()
    if row.provider == "brevo":
        return MailConfig(
            enabled=True, provider="brevo", api_key=crypto.decrypt(row.brevo_api_key),
            from_addr=row.sender_email or "", sender_name=row.sender_name or "",
        )
    return MailConfig(
        enabled=True, provider="smtp", host=row.smtp_host or "", port=row.smtp_port,
        username=row.smtp_username or "", password=crypto.decrypt(row.smtp_password), starttls=row.smtp_starttls,
        from_addr=row.smtp_from or row.smtp_username or "",
    )
