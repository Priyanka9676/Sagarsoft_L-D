"""SMTP: sends a batch of mails over one connection (KANVAS_LMS_SMTP_* settings). Never raises; each mail gets a result."""
from __future__ import annotations

import logging
import smtplib
from collections.abc import Sequence
from dataclasses import dataclass
from email.message import EmailMessage

from ...core.config import Settings, get_settings
from ...core.enums import NotificationStatus
from .render import plain_text

log = logging.getLogger("kanvas.lms.notifications")
TIMEOUT_SECONDS = 20

Result = tuple[NotificationStatus, "str | None"]


@dataclass(frozen=True)
class Mail:
    key: int  # the history row it belongs to
    to_addr: str
    subject: str
    body_html: str
    # images shown inside the HTML part, as (content id, bytes, "type/subtype"): referenced there as src="cid:<id>"
    inline_images: tuple[tuple[str, bytes, str], ...] = ()
    body_text: str | None = None  # the plain-text part; None: derived from body_html


def configured() -> bool:
    return bool(get_settings().lms_smtp_host)


def _connect(s: Settings) -> smtplib.SMTP:
    smtp = smtplib.SMTP(s.lms_smtp_host, s.lms_smtp_port, timeout=TIMEOUT_SECONDS)
    try:
        if s.lms_smtp_starttls:
            smtp.starttls()
        if s.lms_smtp_username:
            smtp.login(s.lms_smtp_username, s.lms_smtp_password)
    except Exception:
        smtp.close()
        raise
    return smtp


def _message(s: Settings, mail: Mail) -> EmailMessage:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.lms_smtp_from or s.lms_smtp_username, mail.to_addr, mail.subject
    msg.set_content(mail.body_text if mail.body_text is not None else plain_text(mail.body_html))
    msg.add_alternative(mail.body_html, subtype="html")
    html_part = msg.get_payload()[1]
    for cid, data, mime in mail.inline_images:
        maintype, subtype = mime.split("/", 1)
        html_part.add_related(data, maintype, subtype, cid=f"<{cid}>", disposition="inline", filename=f"{cid}.{subtype}")
    return msg


def _error(exc: Exception) -> str:
    """The error's type and SMTP code only: the server's text may echo addresses or content."""
    code = getattr(exc, "smtp_code", None)
    return f"{type(exc).__name__}{f' {code}' if code else ''}"[:500]


def send_all(mails: Sequence[Mail]) -> dict[int, Result]:
    """{mail key: (status, error)} for every mail."""
    s = get_settings()
    if not s.lms_smtp_host:
        return {m.key: (NotificationStatus.SKIPPED_NOT_CONFIGURED, None) for m in mails}
    results: dict[int, Result] = {}
    smtp: smtplib.SMTP | None = None
    try:
        for mail in mails:
            if smtp is None:  # first mail, or the server dropped the connection
                smtp = _connect(s)
            try:
                smtp.send_message(_message(s, mail))
                results[mail.key] = (NotificationStatus.SENT, None)
            except smtplib.SMTPServerDisconnected as exc:
                results[mail.key] = (NotificationStatus.FAILED, _error(exc))
                smtp = None
            except (smtplib.SMTPException, ValueError) as exc:  # this mail was refused; the connection is still usable
                results[mail.key] = (NotificationStatus.FAILED, _error(exc))
    except Exception as exc:  # noqa: BLE001 - cannot connect / log in: every mail not sent yet fails
        log.warning("notification e-mail: cannot reach the mail server (%s)", type(exc).__name__)
        for mail in mails:
            results.setdefault(mail.key, (NotificationStatus.FAILED, _error(exc)))
    finally:
        if smtp is not None:
            try:
                smtp.quit()
            except Exception:  # noqa: BLE001
                smtp.close()
    return results
