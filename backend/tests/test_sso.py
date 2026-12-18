"""Sign in with Microsoft (services/sso.py). Microsoft itself is replaced: no test talks to it."""
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from app import models as lm
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import REFRESH_COOKIE, hash_password
from app.main import app
from app.services import azure

APP = "http://localhost:5173"


@pytest.fixture()
def client(Session, monkeypatch):
    s = get_settings()
    monkeypatch.setattr(s, "azure_directory_id", "tenant")
    monkeypatch.setattr(s, "azure_client_id", "client")
    monkeypatch.setattr(s, "azure_client_secret", "secret")
    monkeypatch.setattr(s, "cors_origins", [APP])
    monkeypatch.setattr(s, "lms_app_url", "")  # not the one in .env
    monkeypatch.setattr(s, "lms_cookie_secure", False)
    monkeypatch.setattr(s, "lms_refresh_cookie_samesite", "lax")
    with Session() as db:
        db.add(lm.Role(id=1, code="employee", name="Employee"))
        for uid, email, active in ((1, "ann@example.com", True), (2, "gone@example.com", False)):
            db.add(lm.LmsUser(id=uid, name="Ann", email=email, password_hash=hash_password("Secret-123"), role_id=1, is_active=active))
        db.commit()

    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _db
    yield TestClient(app)
    app.dependency_overrides.clear()


def start(client, return_to=APP) -> dict:
    """Follows /sso/login up to Microsoft and returns what was sent there."""
    answer = client.get("/lms/auth/sso/login", params={"returnTo": return_to}, follow_redirects=False)
    assert answer.status_code == 302
    assert answer.headers["location"].startswith("https://login.microsoftonline.com/tenant/oauth2/v2.0/authorize?")
    return {k: v[0] for k, v in parse_qs(urlsplit(answer.headers["location"]).query).items()}


def come_back(client, monkeypatch, claims, *, state=None):
    sent = start(client)
    monkeypatch.setattr(azure, "redeem_code", lambda code, *, code_verifier, nonce: claims)
    return client.get(
        "/lms/auth/sso/callback", params={"code": "abc", "state": state or sent["state"]}, follow_redirects=False
    )


def test_the_sign_in_page_is_told_whether_microsoft_is_set_up(client, monkeypatch):
    assert client.get("/lms/auth/sso/config").json() == {"enabled": True}
    monkeypatch.setattr(get_settings(), "azure_client_secret", "")
    assert client.get("/lms/auth/sso/config").json() == {"enabled": False}
    assert client.get("/lms/auth/sso/login", follow_redirects=False).status_code == 404


def test_a_known_user_gets_a_session(client, monkeypatch):
    answer = come_back(client, monkeypatch, {"preferred_username": "Ann@Example.com"})
    assert answer.headers["location"] == f"{APP}/"
    assert answer.cookies.get(REFRESH_COOKIE)
    refreshed = client.post("/lms/auth/refresh", headers={"X-LMS-Client": "web", "Origin": APP})
    assert refreshed.status_code == 200 and refreshed.json()["accessToken"]


@pytest.mark.parametrize("email, reason", [("nobody@example.com", "not_registered"), ("gone@example.com", "inactive")])
def test_no_session_without_an_active_account(client, monkeypatch, email, reason):
    answer = come_back(client, monkeypatch, {"preferred_username": email})
    assert answer.headers["location"] == f"{APP}/login?sso={reason}"
    assert answer.cookies.get(REFRESH_COOKIE) is None


def test_a_state_that_was_not_sent_is_refused(client, monkeypatch):
    answer = come_back(client, monkeypatch, {"preferred_username": "ann@example.com"}, state="forged")
    assert answer.headers["location"].endswith("/login?sso=expired")
    assert answer.cookies.get(REFRESH_COOKIE) is None


def test_the_browser_is_never_sent_to_an_origin_that_is_not_listed(client, monkeypatch):
    start(client, "https://evil.example.com")
    monkeypatch.setattr(azure, "redeem_code", lambda *a, **k: {})
    answer = client.get("/lms/auth/sso/callback", params={"error": "access_denied", "state": "x"}, follow_redirects=False)
    assert answer.headers["location"].startswith(APP)


def test_email_login_still_works(client):
    answer = client.post("/lms/auth/login", json={"identifier": "ann@example.com", "password": "Secret-123"}, headers={"Origin": APP})
    assert answer.status_code == 200


def test_signing_in_goes_on_to_the_page_an_email_linked_to(client, monkeypatch):
    sent = start(client, f"{APP}/my-learning/7")
    monkeypatch.setattr(azure, "redeem_code", lambda code, *, code_verifier, nonce: {"preferred_username": "ann@example.com"})
    answer = client.get("/lms/auth/sso/callback", params={"code": "abc", "state": sent["state"]}, follow_redirects=False)
    assert answer.headers["location"] == f"{APP}/my-learning/7"
