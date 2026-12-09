"""A refresh cookie only continues its session from the domain (Origin) of the tenant the session belongs to."""
import pytest
from fastapi.testclient import TestClient

from app.core import cors
from app import models as m
from app import models as lm
from app.core.database import get_db
from app.core.security import REFRESH_COOKIE
from app.core.security import hash_password
from app.main import app

A_ORIGIN = "http://a.localhost:5713"
B_ORIGIN = "http://b.localhost:5713"
PASSWORD = "Str0ng!Passw0rd#1"


@pytest.fixture()
def client(Session, monkeypatch):
    monkeypatch.setattr(cors, "ReadSessionLocal", Session)
    with Session() as db:
        db.add_all([
            m.Tenant(id=1, name="A", code="a", status="Active", domain="a.localhost:5713"),
            m.Tenant(id=2, name="B", code="b", status="Active", domain="b.localhost:5713"),
        ])
        db.add(lm.Role(id=1, code="employee", name="Employee"))
        db.add(lm.LmsUser(
            id=1, tenant_id=1, name="A", email="a@x.io", employee_code="E-A",
            password_hash=hash_password(PASSWORD), role_id=1, is_active=True,
        ))
        db.commit()

    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _db
    # secure=False cookies would otherwise be dropped over http, so the cookie is passed explicitly instead of via the jar
    yield TestClient(app)
    app.dependency_overrides.clear()


def logged_in_cookie(client) -> str:
    r = client.post("/lms/auth/login", json={"identifier": "a@x.io", "password": PASSWORD}, headers={"Origin": A_ORIGIN})
    assert r.status_code == 200, r.text
    return r.cookies.get(REFRESH_COOKIE) or next(
        c.split("=", 1)[1].split(";", 1)[0] for c in r.headers.get_list("set-cookie") if c.startswith(REFRESH_COOKIE)
    )


def refresh(client, cookie, origin):
    client.cookies.clear()
    return client.post(
        "/lms/auth/refresh", headers={"Origin": origin, "X-LMS-Client": "web"}, cookies={REFRESH_COOKIE: cookie},
    )


def test_refresh_from_the_sessions_own_domain_works(client):
    r = refresh(client, logged_in_cookie(client), A_ORIGIN)
    assert r.status_code == 200, r.text
