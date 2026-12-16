"""Sends a batch of mails by SMTP (over one connection) or the Brevo API, as mail_config says. Never raises; each mail
gets a result."""
from __future__ import annotations

import json
import logging
import re
import smtplib
import urllib.request
from collections.abc import Sequence
from dataclasses import dataclass
from email.message import EmailMessage

from ...core.enums import NotificationStatus
from .mail_config import MailConfig
from .render import plain_text

log = logging.getLogger("kanvas.lms.notifications")
TIMEOUT_SECONDS = 20
BREVO_URL = "https://api.brevo.com/v3/smtp/email"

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


def _connect(c: MailConfig) -> smtplib.SMTP:
    smtp = smtplib.SMTP(c.host, c.port, timeout=TIMEOUT_SECONDS)
    try:
        if c.starttls:
            smtp.starttls()
        if c.username:
            smtp.login(c.username, c.password)
    except Exception:
        smtp.close()
        raise
    return smtp


def _message(c: MailConfig, mail: Mail) -> EmailMessage:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = c.from_addr, mail.to_addr, mail.subject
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


def _brevo_payload(c: MailConfig, mail: Mail) -> dict:
    """The Brevo API has no inline pictures, so a `cid:` image is shown as its alternative text (the organisation's
    name in place of the logo)."""
    body = re.sub(r'<img src="cid:[^"]*" alt="([^"]*)"[^>]*>', r'<strong style="font-size:18px">\1</strong>', mail.body_html)
    sender = {"email": c.from_addr, **({"name": c.sender_name} if c.sender_name else {})}
    return {
        "sender": sender, "to": [{"email": mail.to_addr}], "subject": mail.subject, "htmlContent": body,
        "textContent": mail.body_text if mail.body_text is not None else plain_text(mail.body_html),
    }


def _brevo_post(c: MailConfig, payload: dict) -> None:
    request = urllib.request.Request(
        BREVO_URL, data=json.dumps(payload).encode(), method="POST",
        headers={"api-key": c.api_key, "Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS):  # a 4xx / 5xx answer raises HTTPError
        pass


def _send_brevo(c: MailConfig, mails: Sequence[Mail]) -> dict[int, Result]:
    results: dict[int, Result] = {}
    for mail in mails:
        try:
            _brevo_post(c, _brevo_payload(c, mail))
            results[mail.key] = (NotificationStatus.SENT, None)
        except Exception as exc:  # noqa: BLE001 - refused or unreachable: this mail fails, the next one is tried
            code = getattr(exc, "code", None)
            results[mail.key] = (NotificationStatus.FAILED, f"{type(exc).__name__}{f' {code}' if code else ''}")
    return results


def send_all(mails: Sequence[Mail], c: MailConfig) -> dict[int, Result]:
    """{mail key: (status, error)} for every mail."""
    if not c.configured:
        return {m.key: (NotificationStatus.SKIPPED_NOT_CONFIGURED, None) for m in mails}
    if c.provider == "brevo":
        return _send_brevo(c, mails)
    results: dict[int, Result] = {}
    smtp: smtplib.SMTP | None = None
    try:
        for mail in mails:
            if smtp is None:  # first mail, or the server dropped the connection
                smtp = _connect(c)
            try:
                smtp.send_message(_message(c, mail))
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
