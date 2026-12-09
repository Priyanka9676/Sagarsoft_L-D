"""Sends queued e-mails: notification_log rows with channel `email` and status `pending`.

It runs outside any request - as a background task right after the response that queued the mails, and from the
scheduler for mails a restart interrupted - so it opens its own short sessions. The database is never held open while
the mail server is being talked to: each chunk is claimed in one short transaction (one more attempt, so two senders
never take the same row), sent over one SMTP connection, and its results recorded in another. The body is rendered from
the type's current template and the placeholder values kept on the row; the subject is the one the row already shows.
"""
from __future__ import annotations

import html
import logging
from collections import Counter
from collections.abc import Sequence

from sqlalchemy.orm import Session

from ...core.database import SessionLocal
from ...core.utils import utcnow
from ...core.enums import NotificationEvent, NotificationStatus
from ...models import NotificationLog
from ...repositories import notifications as repo
from . import catalog, config, layout, mailer, render

log = logging.getLogger("kanvas.lms.notifications")
CHUNK = 50


def deliver_emails(log_ids: Sequence[int]) -> dict[str, int]:
    """Sends the pending e-mails among `log_ids`. Returns how many ended in each status."""
    ids = list(dict.fromkeys(log_ids))
    counts: Counter[str] = Counter()
    for start in range(0, len(ids), CHUNK):
        try:
            for status in _deliver_chunk(ids[start:start + CHUNK]).values():
                counts[status.value] += 1
        except Exception:  # noqa: BLE001 - the rows stay pending; the scheduler tries them again
            log.exception("notification e-mail delivery failed")
    return dict(counts)


def _deliver_chunk(ids: list[int]) -> dict[int, NotificationStatus]:
    with SessionLocal() as db:
        rows = repo.claim_pending_emails(db, ids, utcnow())
        mails, results = _render(db, rows)
        db.commit()
    if mails:
        results.update(mailer.send_all(mails))
    if results:
        with SessionLocal() as db:
            repo.set_email_results(db, results, utcnow())
            db.commit()
    return {k: status for k, (status, _) in results.items()}


def _render(db: Session, rows: list[NotificationLog]) -> tuple[list[mailer.Mail], dict]:
    configs: dict[tuple[int, str], config.TypeConfig] = {}
    brands: dict[int, layout.EmailBrand] = {}
    mails: list[mailer.Mail] = []
    results: dict[int, tuple[NotificationStatus, str | None]] = {}
    for row in rows:
        if not row.to_addrs:
            results[row.id] = (NotificationStatus.SKIPPED_NO_RECIPIENT, None)
            continue
        try:
            key = (row.tenant_id, row.event_type or "")
            if key not in configs:
                configs[key] = config.resolve(db, row.tenant_id, NotificationEvent(row.event_type))
            if row.tenant_id not in brands:
                brands[row.tenant_id] = layout.brand_for(db, row.tenant_id)
            content = email_body(configs[key].body_html, row.context or {})
            mails.append(branded_mail(
                row.id, row.to_addrs, row.subject or "", content, brands[row.tenant_id],
                title=row.subject or "", label=type_name(row.event_type),
            ))
        except Exception as exc:  # noqa: BLE001 - e.g. a retired notification type
            results[row.id] = (NotificationStatus.FAILED, f"Cannot render ({type(exc).__name__})")
    return mails, results


def branded_mail(
    key: int, to_addr: str, subject: str, content_html: str, brand: layout.EmailBrand, *, title: str, label: str,
) -> mailer.Mail:
    """A mail whose message sits in the branded frame, with the logo attached inline. `title`: the heading (the subject
    without a "[Test]" mark); `label`: the notification type's name."""
    text = [title, "", render.plain_text(content_html)]
    if brand.app_url:
        text += ["", f"Open {brand.name}: {brand.app_url}"]
    text += ["", "--", f"This is an automated message from {brand.name}. Please do not reply to this e-mail."]
    if brand.support_email:
        text.append(f"Need help? Contact {brand.support_email}")
    return mailer.Mail(
        key, to_addr, subject, layout.wrap(content_html, brand, inline_logo=True, title=title, label=label),
        inline_images=((layout.LOGO_CID, brand.logo, brand.logo_mime),), body_text="\n".join(text),
    )


def type_name(event_type: str | None) -> str:
    spec = catalog.spec(event_type or "")
    return spec.name if spec is not None else ""


def email_body(body_template: str, context: dict) -> str:
    """The e-mail body: the rendered template, after the copy note when the mail is a copy."""
    body = render.render(body_template, context, escape=True)
    note = context.get("_note")
    if note:
        body = (
            '<p style="margin:0 0 20px;padding:10px 14px;background:#fff8e6;border:1px solid #f1dfa8;border-radius:6px;'
            f'font-size:13px;line-height:1.5;color:#6b5a1e">{html.escape(str(note))}</p>'
        ) + body
    return body
