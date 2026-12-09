"""Notification configuration for administrators (`notification_template.manage`): every type's texts, its channels,
recipient groups and reminder intervals; preview; a test send to oneself; reset to the defaults.

A change is saved on the tenant's own row of the type (created from the row in effect on the first change), so the default
row stays untouched and a reset simply deletes the tenant's row.
"""
from __future__ import annotations

from fastapi import HTTPException, Request, status

from ...core.config import get_settings
from ...core.enums import NotificationChannel, NotificationEvent, NotificationStatus
from ...models import NotificationLog, NotificationTemplate, UserNotification
from ...repositories import notifications as repo
from ...schemas.notifications import (
    NotificationConfigOut, NotificationPreviewIn, NotificationPreviewOut, NotificationTypeIn, NotificationTypeOut,
    RecipientGroupOut, TestSendOut,
)
from ...core.security import AuthContext
from .. import audit
from . import catalog, config, layout, mailer, render
from .config import TypeConfig
from .delivery import branded_mail, email_body, type_name
from .dispatcher import email_of

_TEXT_FIELDS = ("subject", "body_html", "inapp_title", "inapp_body")


def _unprocessable(msg: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, [{"loc": ["body"], "msg": msg}])


def _validate_texts(key: str, *, subject: str, body_html: str, inapp_title: str | None, inapp_body: str | None) -> None:
    try:
        render.validate(key, subject=subject, body_html=body_html, inapp_title=inapp_title, inapp_body=inapp_body)
    except render.TemplateError as exc:
        raise _unprocessable(str(exc))


def type_out(cfg: TypeConfig) -> NotificationTypeOut:
    s = cfg.spec
    return NotificationTypeOut(
        event_type=s.event, name=s.name, description=s.description, trigger=s.trigger,
        template_id=cfg.row.id if cfg.row is not None else None, is_customized=cfg.is_customized, is_enabled=cfg.is_enabled,
        email_enabled=cfg.email_enabled, inapp_enabled=cfg.inapp_enabled, recipient_groups=list(cfg.recipient_groups),
        allowed_recipient_groups=list(s.allowed_groups), supports_reminders=s.supports_reminders,
        reminder_days=list(cfg.reminder_days), subject=cfg.subject, body_html=cfg.body_html, inapp_title=cfg.inapp_title,
        inapp_body=cfg.inapp_body, placeholders=list(s.placeholders),
    )


# --------------------------------------------------------------------------------------------- types
def get_config(ctx: AuthContext) -> NotificationConfigOut:
    return NotificationConfigOut(
        types=[type_out(c) for c in config.resolve_all(ctx.db, ctx.tenant_id).values()],
        recipient_groups=[RecipientGroupOut(code=g.group, name=g.name, description=g.description) for g in catalog.GROUPS.values()],
        email_notifications=get_settings().lms_email_notifications, email_configured=mailer.configured(), max_reminders=catalog.MAX_REMINDERS, max_reminder_days=catalog.MAX_REMINDER_DAYS,
    )


def _own_row(ctx: AuthContext, cfg: TypeConfig) -> NotificationTemplate:
    """The tenant's row of the type, created from the row in effect (or the built-in defaults) when there is none."""
    row = repo.tenant_override(ctx.db, ctx.tenant_id, cfg.event.value)
    if row is not None:
        return row
    src, s = cfg.row, cfg.spec
    row = NotificationTemplate(
        tenant_id=ctx.tenant_id, template_key=s.event.value, name=s.name,
        subject=src.subject if src else s.subject, body_html=src.body_html if src else s.body_html,
        inapp_title=src.inapp_title if src else None, inapp_body=src.inapp_body if src else None,
        email_enabled=src.email_enabled if src else None, inapp_enabled=src.inapp_enabled if src else None,
        recipient_groups=src.recipient_groups if src else None, reminder_days=src.reminder_days if src else None,
        is_active=src.is_active if src else True, created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    repo.add_template(ctx.db, row)
    return row


def _check_delivery(cfg: TypeConfig, data: dict) -> None:
    s = cfg.spec
    if "recipient_groups" in data:
        groups = data["recipient_groups"]
        if not groups:
            raise _unprocessable("Choose at least one recipient group")
        refused = [g.value for g in groups if g not in s.allowed_groups]
        if refused:
            allowed = ", ".join(g.value for g in s.allowed_groups)
            raise _unprocessable(f"{s.name} cannot be sent to: {', '.join(refused)}. Allowed: {allowed}")
    if "reminder_days" in data:
        if not s.supports_reminders:
            raise _unprocessable(f"{s.name} is not a reminder, so it has no reminder days")
        if not data["reminder_days"]:
            raise _unprocessable("Choose at least one reminder day (switch the notification off to stop it)")


def update_type(ctx: AuthContext, request: Request, event: NotificationEvent, body: NotificationTypeIn) -> NotificationTypeOut:
    """Partial: only the fields sent (and not null) change."""
    data = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    cfg = config.resolve(ctx.db, ctx.tenant_id, event)
    if not data:
        return type_out(cfg)
    _check_delivery(cfg, data)
    if any(f in data for f in _TEXT_FIELDS):
        _validate_texts(event.value, **{f: data.get(f, getattr(cfg, f)) for f in _TEXT_FIELDS})
    row = _own_row(ctx, cfg)
    for f in _TEXT_FIELDS + ("email_enabled", "inapp_enabled", "reminder_days"):
        if f in data:
            setattr(row, f, data[f])
    if "recipient_groups" in data:
        row.recipient_groups = [g.value for g in cfg.spec.allowed_groups if g in data["recipient_groups"]]
    if "is_enabled" in data:
        row.is_active = data["is_enabled"]
    row.updated_by = ctx.user_id
    ctx.db.flush()
    audit.record(
        ctx.db, request, action="notification_type_updated", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="notification_template", entity_id=row.id,
        details={"type": event.value, "fields": sorted(data)},
    )
    ctx.db.commit()
    return type_out(config.effective(cfg.spec, row))


def reset_type(ctx: AuthContext, request: Request, event: NotificationEvent) -> NotificationTypeOut:
    """Back to the defaults: the tenant's row of the type is deleted."""
    row = repo.tenant_override(ctx.db, ctx.tenant_id, event.value)
    if row is not None:
        repo.delete_template(ctx.db, row)
        audit.record(
            ctx.db, request, action="notification_type_reset", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
            actor_role=ctx.role_code, entity_type="notification_template", entity_id=row.id, details={"type": event.value},
        )
        ctx.db.commit()
    return type_out(config.resolve(ctx.db, ctx.tenant_id, event))


def _sample(ctx: AuthContext) -> dict[str, str]:
    return {**catalog.SAMPLE, "tenant_name": ctx.tenant_name}


def _rendered(
    key: str, values: dict, *, subject: str, body_html: str, inapp_title: str, inapp_body: str,
    brand: layout.EmailBrand | None = None,
) -> NotificationPreviewOut:
    """`brand`: the html is the whole branded e-mail as a browser shows it (a preview); None: the message alone."""
    _validate_texts(key, subject=subject, body_html=body_html, inapp_title=inapp_title, inapp_body=inapp_body)
    content = email_body(body_html, values)
    shown_subject = render.single_line(render.render(subject, values, escape=False), 300)
    return NotificationPreviewOut(
        subject=shown_subject,
        html=layout.wrap(content, brand, inline_logo=False, title=shown_subject, label=type_name(key))
        if brand is not None else content,
        inapp_title=render.single_line(render.render(inapp_title, values, escape=False), 200),
        inapp_body=render.render(inapp_body, values, escape=False).strip(),
    )


def preview_type(ctx: AuthContext, event: NotificationEvent, body: NotificationPreviewIn) -> NotificationPreviewOut:
    """The texts sent (else the saved ones) rendered with sample values. Nothing is saved or sent."""
    cfg = config.resolve(ctx.db, ctx.tenant_id, event)
    sent = body.model_dump(exclude_none=True)
    return _rendered(
        event.value, _sample(ctx), **{f: sent.get(f, getattr(cfg, f)) for f in _TEXT_FIELDS},
        brand=layout.brand_for(ctx.db, ctx.tenant_id),
    )


def test_send(ctx: AuthContext, request: Request, event: NotificationEvent) -> TestSendOut:
    """Sends the type's saved texts, with sample values, to the caller: to their inbox, and by e-mail right away (so the
    mail server settings can be checked). Recorded in the history like any notification; the switches do not apply."""
    db = ctx.db
    cfg = config.resolve(db, ctx.tenant_id, event)
    values = {**_sample(ctx), "recipient_name": ctx.user.name, "learner_name": ctx.user.name}
    out = _rendered(event.value, values, **{f: getattr(cfg, f) for f in _TEXT_FIELDS})
    base = dict(
        tenant_id=ctx.tenant_id, event_type=event.value, template_key=event.value, entity_type="test",
        recipient_user_id=ctx.user_id, created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    inbox = UserNotification(
        tenant_id=ctx.tenant_id, user_id=ctx.user_id, event_type=event.value, title=f"[Test] {out.inapp_title}"[:200],
        message=out.inapp_body, entity_type="test", created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    repo.add(db, inbox)
    db.flush()
    repo.add(db, NotificationLog(
        **base, channel=NotificationChannel.IN_APP, notification_id=inbox.id, subject=inbox.title, provider="in_app",
        status=NotificationStatus.SENT,
    ))
    audit.record(
        db, request, action="notification_test_sent", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="notification_template", details={"type": event.value},
    )
    db.commit()  # before talking to the mail server, which can take a while
    if not get_settings().lms_email_notifications:  # notifications are in-app only
        return TestSendOut(in_app=True, email_status="disabled", email_error=None, to_addr=None)

    to_addr, subject = email_of(ctx.user), f"[Test] {out.subject}"[:300]
    error = None
    if not to_addr:
        email_status = NotificationStatus.SKIPPED_NO_RECIPIENT
    else:
        mail = branded_mail(
            0, to_addr, subject, out.html, layout.brand_for(db, ctx.tenant_id), title=out.subject,
            label=type_name(event.value),
        )
        email_status, error = mailer.send_all([mail])[0]
    repo.add(db, NotificationLog(
        **base, channel=NotificationChannel.EMAIL, to_addrs=to_addr, subject=subject,
        provider="smtp" if email_status in (NotificationStatus.SENT, NotificationStatus.FAILED) else None,
        status=email_status, error_message=error, attempts=1 if to_addr else 0, context=values,
    ))
    db.commit()
    return TestSendOut(in_app=True, email_status=email_status.value, email_error=error, to_addr=to_addr)
