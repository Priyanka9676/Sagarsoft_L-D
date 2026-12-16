"""Admin Panel > Email Settings: saving, the secrets, and sending by the chosen provider."""
from __future__ import annotations

from app.core import crypto
from app.core.config import get_settings
from app.models import EmailSettings, NotificationLog
from app.notifications.services import mailer

from .test_notifications import ADMIN, client, isolated, people, smtp  # noqa: F401 - fixtures

URL = "/lms/notifications/email-settings"
SMTP = {
    "provider": "smtp", "smtpHost": "smtp.office365.com", "smtpPort": 587, "smtpUsername": "hub@acme.org",
    "smtpPassword": "s3cret", "smtpFrom": "hub@acme.org", "smtpStarttls": True,
}
BREVO = {"provider": "brevo", "brevoApiKey": "xkeysib-abc", "senderEmail": "hub@acme.org", "senderName": "Learning Hub"}


def test_nothing_saved_shows_the_server_settings(client):
    out = client(ADMIN, "settings.manage").get(URL).json()
    assert out["saved"] is False and out["provider"] == "smtp"


def test_secrets_are_encrypted_kept_and_never_returned(client, db):
    api = client(ADMIN, "settings.manage")
    r = api.put(URL, json=SMTP)
    assert r.status_code == 200, r.text
    assert r.json()["hasSmtpPassword"] is True and "s3cret" not in r.text
    stored = db.get(EmailSettings, 1).smtp_password
    assert stored != "s3cret" and crypto.decrypt(stored) == "s3cret"

    assert api.put(URL, json={**SMTP, "smtpPassword": "", "smtpPort": 25}).status_code == 200
    db.expire_all()
    assert crypto.decrypt(db.get(EmailSettings, 1).smtp_password) == "s3cret"


def test_a_stored_password_is_not_sent_to_another_server(client):
    api = client(ADMIN, "settings.manage")
    api.put(URL, json=SMTP)
    r = api.put(URL, json={**SMTP, "smtpPassword": "", "smtpHost": "smtp.elsewhere.org"})
    assert r.status_code == 422 and "password" in r.text.lower()


def test_needs_settings_manage(client):
    assert client(ADMIN, "dashboard.view").get(URL).status_code == 403


def test_test_email_goes_by_brevo(client, monkeypatch):
    sent = []
    monkeypatch.setattr(mailer, "_brevo_post", lambda c, payload: sent.append((c.api_key, payload)))
    api = client(ADMIN, "settings.manage")
    assert api.put(URL, json=BREVO).status_code == 200
    r = api.post(f"{URL}/test", json={"to": "you@acme.org"})
    assert r.json() == {"status": "sent", "error": None}
    key, payload = sent[0]
    assert key == "xkeysib-abc" and payload["to"] == [{"email": "you@acme.org"}]
    assert payload["sender"] == {"email": "hub@acme.org", "name": "Learning Hub"}
    assert "cid:" not in payload["htmlContent"]


def test_test_email_goes_by_saved_smtp(client, smtp, db):
    api = client(ADMIN, "settings.manage")
    api.put(URL, json=SMTP)
    assert api.post(f"{URL}/test", json={"to": "you@acme.org"}).json()["status"] == "sent"
    assert smtp.outbox[0]["From"] == "hub@acme.org"
    logged = db.query(NotificationLog).filter_by(event_type="email_test").one()
    assert (logged.to_addrs, logged.status.value, logged.provider) == ("you@acme.org", "sent", "smtp")


def test_wrong_key_and_unsupported_port_are_refused(client):
    api = client(ADMIN, "settings.manage")
    assert api.put(URL, json={**BREVO, "brevoApiKey": "xsmtpsib-abc"}).status_code == 422
    assert api.put(URL, json={**SMTP, "smtpPort": 465}).status_code == 422


def test_the_first_save_keeps_the_server_password(client, db, monkeypatch):
    for name, value in (("lms_smtp_host", SMTP["smtpHost"]), ("lms_smtp_username", SMTP["smtpUsername"]), ("lms_smtp_password", "from-env")):
        monkeypatch.setattr(get_settings(), name, value)
    r = client(ADMIN, "settings.manage").put(URL, json={**SMTP, "smtpPassword": ""})
    assert r.status_code == 200, r.text
    assert crypto.decrypt(db.get(EmailSettings, 1).smtp_password) == "from-env"


def test_a_gmail_account_is_not_accepted_for_outlook(client):
    r = client(ADMIN, "settings.manage").put(URL, json={**SMTP, "smtpUsername": "hub@gmail.com"})
    assert r.status_code == 422 and "Gmail" in r.text
