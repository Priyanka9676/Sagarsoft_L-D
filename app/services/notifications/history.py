"""The notification history (`notification_log.view`): every notification sent, one row per recipient and channel -
recipient, type, sent date and delivery status (and, for in-app ones, when they were read) - with filters, a summary, an
Excel / CSV export, and resending an e-mail that failed or was skipped."""
from __future__ import annotations

from datetime import date

from fastapi import BackgroundTasks, HTTPException, Request, Response, status

from ...core.config import get_settings
from ...core.utils import fmt_datetime, to_local, utcnow
from ...core.enums import NotificationChannel, NotificationStatus
from ...models import NotificationLog
from ...repositories import notifications as repo
from ...schemas.notifications import LogFilter
from ...repositories.scope import tenant_user
from ...schemas.common import DateRange, PageParams, paged
from ...schemas.notifications import LogCountOut, LogSummaryOut, NotificationLogOut
from ...core.security import AuthContext
from .. import audit
from ..report_exports import render_grid
from . import catalog, mailer
from .delivery import deliver_emails
from .dispatcher import email_of

EXPORT_LIMIT = 50_000
STATUS_LABELS = {
    NotificationStatus.PENDING: "Pending", NotificationStatus.SENT: "Sent", NotificationStatus.FAILED: "Failed",
    NotificationStatus.SKIPPED_NO_RECIPIENT: "Skipped (no e-mail address)",
    NotificationStatus.SKIPPED_NOT_CONFIGURED: "Skipped (e-mail not set up)",
}
CHANNEL_LABELS = {NotificationChannel.EMAIL: "E-mail", NotificationChannel.IN_APP: "In-app"}
_RESENDABLE = {NotificationStatus.FAILED, NotificationStatus.SKIPPED_NO_RECIPIENT, NotificationStatus.SKIPPED_NOT_CONFIGURED}
COLUMNS = ["Sent At", "Notification", "Channel", "Recipient", "E-mail", "Subject / Title", "Status", "Read At", "Error"]
WIDTHS = [20, 24, 10, 26, 30, 50, 26, 20, 30]


def make_filter(
    *, event_type: str | None = None, log_status: NotificationStatus | None = None, channel: NotificationChannel | None = None,
    recipient_user_id: int | None = None, q: str | None = None, date_from: date | None = None, date_to: date | None = None,
) -> LogFilter:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "dateFrom must be on or before dateTo")
    return LogFilter(event_type, log_status, channel, recipient_user_id, q, DateRange(date_from, date_to))


def _event_name(event_type: str | None) -> str | None:
    spec = catalog.spec(event_type) if event_type else None
    return spec.name if spec else event_type


def _can_resend(r: NotificationLog) -> bool:
    return (
        get_settings().lms_email_notifications and r.channel == NotificationChannel.EMAIL and r.status in _RESENDABLE
        and r.context is not None
    )


def log_out(r: NotificationLog, recipient_name: str | None, read_at) -> NotificationLogOut:
    return NotificationLogOut(
        id=r.id, event_type=r.event_type, event_name=_event_name(r.event_type), template_key=r.template_key,
        channel=r.channel, entity_type=r.entity_type, entity_id=r.entity_id, recipient_user_id=r.recipient_user_id,
        recipient_name=recipient_name, recipient=r.to_addrs or recipient_name, to_addrs=r.to_addrs, cc_addrs=r.cc_addrs,
        subject=r.subject, provider=r.provider, status=r.status.value, error_message=r.error_message, attempts=r.attempts or 0,
        read_at=read_at, can_resend=_can_resend(r), sent_at=r.sent_at, created_at=r.sent_at,
    )


def list_logs(ctx: AuthContext, f: LogFilter, p: PageParams) -> dict:
    rows, total = repo.search_logs(ctx.db, ctx.tenant_id, f, limit=p.page_size, offset=p.offset)
    return paged([log_out(*row).model_dump(by_alias=True, mode="json") for row in rows], total, p)


def summary(ctx: AuthContext, f: LogFilter) -> LogSummaryOut:
    counts = repo.log_counts(ctx.db, ctx.tenant_id, f)

    def total(*, channel: str | None = None, statuses=None) -> int:
        return sum(n for c, s, n, _ in counts if (channel is None or c == channel) and (statuses is None or s in statuses))

    in_app = NotificationChannel.IN_APP.value
    read = sum(r for c, _, _, r in counts if c == in_app)
    return LogSummaryOut(
        total=total(), sent=total(statuses={"sent"}), pending=total(statuses={"pending"}), failed=total(statuses={"failed"}),
        skipped=total(statuses={"skipped_no_recipient", "skipped_not_configured"}),
        in_app_read=read, in_app_unread=total(channel=in_app, statuses={"sent"}) - read,
        by_channel_and_status=[LogCountOut(channel=c, status=s, count=n) for c, s, n, _ in sorted(counts)],
    )


def export(ctx: AuthContext, request: Request, fmt: str, f: LogFilter) -> Response:
    rows = repo.logs_for_export(ctx.db, ctx.tenant_id, f, limit=EXPORT_LIMIT)
    grid: list[list] = [COLUMNS]
    for r, name, read_at in rows:
        grid.append([
            fmt_datetime(r.sent_at), _event_name(r.event_type) or "", CHANNEL_LABELS.get(r.channel, str(r.channel)),
            name or "", r.to_addrs or "", r.subject or "", STATUS_LABELS.get(r.status, str(r.status)),
            fmt_datetime(read_at) if read_at else "", r.error_message or "",
        ])
    audit.record(
        ctx.db, request, action="notification_log_exported", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="notification_log", details={"format": fmt, "rows": len(rows)},
    )
    ctx.db.commit()
    return render_grid(
        fmt, f"notification-history_{to_local(utcnow()):%Y-%m-%d}", grid, header_rows=[0], table=True, widths=WIDTHS,
    )


def resend(ctx: AuthContext, request: Request, background: BackgroundTasks, log_id: int) -> NotificationLogOut:
    """Queues a failed or skipped e-mail again, to the recipient's current address; it is sent after the response."""
    db = ctx.db
    row = repo.tenant_log(db, ctx.tenant_id, log_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")
    if row.channel != NotificationChannel.EMAIL:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only e-mails can be resent")
    if row.status not in _RESENDABLE:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only an e-mail that failed or was skipped can be resent")
    if row.context is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This e-mail was recorded before resending was possible")
    if not get_settings().lms_email_notifications:
        raise HTTPException(status.HTTP_409_CONFLICT, "Notifications are in-app only: e-mails are switched off")
    if not mailer.configured():
        raise HTTPException(status.HTTP_409_CONFLICT, "E-mail is not set up on the server (KANVAS_LMS_SMTP_HOST)")
    user = tenant_user(db, ctx.tenant_id, row.recipient_user_id) if row.recipient_user_id else None
    to_addr = (email_of(user) if user is not None else None) or row.to_addrs
    if not to_addr:
        raise HTTPException(status.HTTP_409_CONFLICT, "The recipient has no e-mail address")
    row.status, row.to_addrs, row.error_message, row.updated_by = NotificationStatus.PENDING, to_addr, None, ctx.user_id
    audit.record(
        db, request, action="notification_resent", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="notification_log", entity_id=row.id, details={"type": row.event_type},
    )
    db.commit()
    background.add_task(deliver_emails, [row.id])
    return log_out(row, user.name if user is not None else None, None)
