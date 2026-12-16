"""Admin Panel > Email Settings (`settings.manage`): choose Brevo API or SMTP, and send a test e-mail."""
from __future__ import annotations

from fastapi import HTTPException, Request, status

from ...core import crypto
from ...core.enums import NotificationChannel, NotificationStatus
from ...core.security import AuthContext
from ...models import EmailSettings, NotificationLog
from ...services import audit
from ..repositories import store as repo
from ..schemas import EmailSettingsIn, EmailSettingsOut, EmailTestIn, EmailTestOut
from . import layout, mail_config, mailer
from .delivery import branded_mail


TEST_EVENT = "email_test"  # the notification log's type for a test e-mail


OUTLOOK_HOSTS = ("smtp.office365.com", "smtp-mail.outlook.com")


def _unprocessable(field: str, msg: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, [{"loc": ["body", field], "msg": msg}])


def get_out(ctx: AuthContext) -> EmailSettingsOut:
    row = mail_config.saved(ctx.db)
    cfg = mail_config.current(ctx.db)
    state = {"email_on": cfg.enabled, "configured": cfg.configured}
    if row is None:
        c = mail_config.from_server()
        return EmailSettingsOut(
            saved=False, provider="smtp", has_brevo_api_key=False, sender_email="", sender_name="", smtp_host=c.host,
            smtp_port=c.port, smtp_username=c.username, has_smtp_password=bool(c.password), smtp_from=c.from_addr,
            smtp_starttls=c.starttls, **state,
        )
    return EmailSettingsOut(
        saved=True, provider=row.provider, has_brevo_api_key=bool(crypto.decrypt(row.brevo_api_key)),
        sender_email=row.sender_email or "", sender_name=row.sender_name or "", smtp_host=row.smtp_host or "",
        smtp_port=row.smtp_port, smtp_username=row.smtp_username or "",
        has_smtp_password=bool(crypto.decrypt(row.smtp_password)), smtp_from=row.smtp_from or "",
        smtp_starttls=row.smtp_starttls, **state,
    )


def update(ctx: AuthContext, request: Request, body: EmailSettingsIn) -> EmailSettingsOut:
    """Only the chosen provider's fields change, so switching back keeps the other's."""
    db = ctx.db
    row = mail_config.saved(db)
    if row is None:
        row = EmailSettings(id=mail_config.SETTINGS_ID, provider=body.provider)
        repo.add_email_settings(db, row)
    row.provider = body.provider
    if body.provider == "brevo":
        key = body.brevo_api_key.strip()
        if not key and not crypto.decrypt(row.brevo_api_key):
            raise _unprocessable("brevoApiKey", "Enter the Brevo API key")
        if key and not key.startswith("xkeysib-"):
            raise _unprocessable("brevoApiKey", "A Brevo API key starts with xkeysib-")
        if not body.sender_email:
            raise _unprocessable("senderEmail", "Enter the sender e-mail address")
        if key:
            row.brevo_api_key = crypto.encrypt(key)
        row.sender_email, row.sender_name = body.sender_email, body.sender_name.strip()
    else:
        if not body.smtp_host:
            raise _unprocessable("smtpHost", "Enter the SMTP host")
        if body.smtp_port == 465:
            raise _unprocessable("smtpPort", "Port 465 is not supported: use 587 with STARTTLS")
        if body.smtp_host.lower() in OUTLOOK_HOSTS and body.smtp_username.lower().endswith("@gmail.com"):
            raise _unprocessable("smtpHost", "A Gmail address cannot sign in to Outlook. Use smtp.gmail.com")
        if not (body.smtp_from or body.smtp_username):
            raise _unprocessable("smtpFrom", "Enter the from address")
        # a stored password goes only to the server and account it was entered for
        # (before the first SMTP save that is the server's KANVAS_LMS_SMTP_PASSWORD, which the screen shows as stored)
        server = mail_config.from_server()
        first = row.smtp_host is None
        kept = server.password if first else crypto.decrypt(row.smtp_password)
        moved = (body.smtp_host, body.smtp_username) != (
            (server.host, server.username) if first else (row.smtp_host, row.smtp_username))
        if body.smtp_username and not body.smtp_password and (moved or not kept):
            raise _unprocessable("smtpPassword", "Enter the password for this server and username")
        if body.smtp_password:
            row.smtp_password = crypto.encrypt(body.smtp_password)
        elif not body.smtp_username:
            row.smtp_password = None
        elif first:
            row.smtp_password = crypto.encrypt(kept)
        row.smtp_host, row.smtp_port, row.smtp_username = body.smtp_host, body.smtp_port, body.smtp_username
        row.smtp_from, row.smtp_starttls = body.smtp_from, body.smtp_starttls
    row.modified_by = ctx.user_id
    db.flush()
    audit.record(
        db, request, action="email_settings_updated", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="email_settings", entity_id=row.id, details={"provider": row.provider},
    )
    db.commit()
    return get_out(ctx)


def test_send(ctx: AuthContext, request: Request, body: EmailTestIn) -> EmailTestOut:
    """Sends one e-mail with the settings in effect, waits for the answer and records it in the notification log."""
    db = ctx.db
    cfg = mail_config.current(db)
    brand = layout.brand_for(db)
    mail = branded_mail(
        0, body.to, f"[Test] {brand.name} e-mail settings",
        "<p>This is a test e-mail. Your e-mail settings work.</p>", brand,
        title="E-mail settings test", label="Test e-mail",
    )
    audit.record(
        db, request, action="email_test_sent", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="email_settings", details={"provider": cfg.provider},
    )
    db.commit()  # before talking to the mail server, which can take a while
    result, error = mailer.send_all([mail], cfg)[0]
    repo.add(db, NotificationLog(
        event_type=TEST_EVENT, template_key=TEST_EVENT, entity_type="test", channel=NotificationChannel.EMAIL,
        to_addrs=body.to, subject=mail.subject, status=result, error_message=error, attempts=1,
        provider=cfg.provider if cfg.configured else None, created_by=ctx.user_id, modified_by=ctx.user_id,
    ))
    db.commit()
    return EmailTestOut(status=NotificationStatus(result).value, error=error)
