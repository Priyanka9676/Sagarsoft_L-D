"""/lms/notifications: notification configuration (`notification_template.manage`) and the notification history
(`notification_log.view`). A user's own inbox is in inbox.py (/lms/notifications/me)."""
from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request

from ...core.enums import NotificationChannel, NotificationEvent, NotificationStatus
from ..schemas import LogFilter
from ...schemas.common import PageParams
from ..schemas import (
    LogSummaryOut, NotificationConfigOut, NotificationLogOut, NotificationPreviewIn, NotificationPreviewOut,
    NotificationTypeIn, NotificationTypeOut, TestSendOut,
    EmailSettingsIn, EmailSettingsOut, EmailTestIn, EmailTestOut,
)
from ...core.security import AuthContext, require_privilege
from ..services import admin, email_settings, history

MANAGE = "notification_template.manage"
VIEW_LOG = "notification_log.view"
SETTINGS = "settings.manage"
router = APIRouter(prefix="/notifications", tags=["LMS Notifications"])



# ------------------------------------------------------------------------------------- e-mail settings
@router.get("/email-settings", response_model=EmailSettingsOut)
def get_email_settings(ctx: AuthContext = Depends(require_privilege(SETTINGS))):
    return email_settings.get_out(ctx)


@router.put("/email-settings", response_model=EmailSettingsOut)
def put_email_settings(body: EmailSettingsIn, request: Request, ctx: AuthContext = Depends(require_privilege(SETTINGS))):
    return email_settings.update(ctx, request, body)


@router.post("/email-settings/test", response_model=EmailTestOut)
def test_email_settings(body: EmailTestIn, request: Request, ctx: AuthContext = Depends(require_privilege(SETTINGS))):
    """Sends a test e-mail to the address given, with the saved settings (waits for the mail server)."""
    return email_settings.test_send(ctx, request, body)


# ------------------------------------------------------------------------------------- configuration
@router.get("/types", response_model=NotificationConfigOut)
def get_config(ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Every notification type with its texts and delivery settings, the recipient groups, and whether e-mail is set up."""
    return admin.get_config(ctx)


@router.put("/types/{event_type}", response_model=NotificationTypeOut)
def update_type(
    event_type: NotificationEvent, body: NotificationTypeIn, request: Request,
    ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Partial update of a type: on/off, channels (emailEnabled, inappEnabled), recipientGroups, reminderDays (reminder
    types only) and the texts. Only the fields sent change. Placeholders are checked against the type's list."""
    return admin.update_type(ctx, request, event_type, body)


@router.post("/types/{event_type}/reset", response_model=NotificationTypeOut)
def reset_type(event_type: NotificationEvent, request: Request, ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Back to the default texts and settings."""
    return admin.reset_type(ctx, request, event_type)


@router.post("/types/{event_type}/preview", response_model=NotificationPreviewOut)
def preview_type(
    event_type: NotificationEvent, body: NotificationPreviewIn, ctx: AuthContext = Depends(require_privilege(MANAGE))
):
    """Renders the texts sent (else the saved ones) with sample values. Nothing is saved or sent."""
    return admin.preview_type(ctx, event_type, body)


@router.post("/types/{event_type}/test", response_model=TestSendOut)
def test_send(event_type: NotificationEvent, request: Request, ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Sends the type, with sample values, to yourself: to your inbox and by e-mail (waits for the mail server)."""
    return admin.test_send(ctx, request, event_type)


# ------------------------------------------------------------------------------------------- history
def log_filter(
    event_type: str | None = Query(None, alias="eventType", max_length=60),
    log_status: NotificationStatus | None = Query(None, alias="status"),
    channel: NotificationChannel | None = Query(None),
    recipient_user_id: int | None = Query(None, alias="recipientUserId"),
    q: str | None = Query(None, max_length=100, description="Subject / title, e-mail address or recipient name"),
    date_from: date | None = Query(None, alias="dateFrom"),
    date_to: date | None = Query(None, alias="dateTo"),
) -> LogFilter:
    return history.make_filter(
        event_type=event_type, log_status=log_status, channel=channel, recipient_user_id=recipient_user_id, q=q,
        date_from=date_from, date_to=date_to,
    )


@router.get("/logs")
def list_logs(
    f: LogFilter = Depends(log_filter), p: PageParams = Depends(), ctx: AuthContext = Depends(require_privilege(VIEW_LOG)),
):
    """The history, newest first: one row per recipient and channel (`NotificationLogOut` items, paged)."""
    return history.list_logs(ctx, f, p)


@router.get("/logs/summary", response_model=LogSummaryOut)
def log_summary(f: LogFilter = Depends(log_filter), ctx: AuthContext = Depends(require_privilege(VIEW_LOG))):
    """Counts of the filtered history by status and channel, and how many in-app notifications were read."""
    return history.summary(ctx, f)


@router.get("/logs/export")
def export_logs(
    request: Request, fmt: Literal["xlsx", "csv"] = Query("xlsx", alias="format"), f: LogFilter = Depends(log_filter),
    ctx: AuthContext = Depends(require_privilege(VIEW_LOG)),
):
    return history.export(ctx, request, fmt, f)


@router.post("/logs/{log_id}/resend", response_model=NotificationLogOut)
def resend(
    log_id: int, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege(VIEW_LOG, MANAGE)),
):
    """Queues a failed or skipped e-mail again, to the recipient's current address (sent right after the response)."""
    return history.resend(ctx, request, background, log_id)
