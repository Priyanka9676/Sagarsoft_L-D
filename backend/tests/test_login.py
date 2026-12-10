"""Sign-in and refresh: one application, one user table. The one JWT names the user and their role."""
import jwt
import pytest
from fastapi.testclient import TestClient

from app import models as lm
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import REFRESH_COOKIE, hash_password
from app.main import app

ORIGIN = "http://localhost:5174"
PASSWORD = "Str0ng!Passw0rd#1"


@pytest.fixture()
def client(Session, monkeypatch):
    monkeypatch.setattr(get_settings(), "cors_origins", [ORIGIN])
    with Session() as db:
        db.add(lm.Role(id=1, code="employee", name="Employee"))
        db.add(lm.LmsUser(
            id=1, name="A", email="a@x.io", employee_code="E-A", password_hash=hash_password(PASSWORD), role_id=1, is_active=True,
        ))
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


def login(client, identifier, password=PASSWORD, origin=ORIGIN):
    headers = {"Origin": origin} if origin else {}
    return client.post("/lms/auth/login", json={"identifier": identifier, "password": password}, headers=headers)


def user(Session, id_):
    with Session() as db:
        return db.get(lm.LmsUser, id_)


def test_a_user_logs_in_with_the_email(client):
    r = login(client, "a@x.io")
    assert r.status_code == 200, r.text
    s = get_settings()
    claims = jwt.decode(r.json()["accessToken"] if "accessToken" in r.json() else r.json()["access_token"],
                        s.lms_jwt_secret, algorithms=[s.lms_jwt_algorithm], audience=s.lms_jwt_audience)
    assert claims["role"] == "employee" and "tid" not in claims
    assert r.json()["user"]["roleName"] == "Employee"


def test_an_email_is_matched_ignoring_case(client):
    assert login(client, "A@X.IO").status_code == 200


def test_an_employee_code_logs_in(client):
    assert login(client, "E-A").status_code == 200


def test_unknown_email_does_not_exist(client):
    r = login(client, "nobody@x.io")
    assert (r.status_code, r.json()["detail"]) == (404, "Email does not exist.")


def test_unknown_code_is_employee_details_not_found(client):
    r = login(client, "NOPE")
    assert (r.status_code, r.json()["detail"]) == (404, "Employee details not found.")


def test_an_origin_that_is_not_listed_cannot_use_the_cookie_flow(client):
    assert login(client, "a@x.io", origin="http://evil.example").status_code == 403


def test_wrong_password_counts_and_locks(client, Session):
    limit = get_settings().lms_max_login_attempts
    for _ in range(limit):
        assert login(client, "a@x.io", password="wrong").status_code == 401
    assert user(Session, 1).locked_until is not None
    assert login(client, "a@x.io").status_code == 423


def test_a_refresh_cookie_continues_the_session(client):
    r = login(client, "a@x.io")
    cookie = r.cookies.get(REFRESH_COOKIE) or next(
        c.split("=", 1)[1].split(";", 1)[0] for c in r.headers.get_list("set-cookie") if c.startswith(REFRESH_COOKIE)
    )
    client.cookies.clear()
    r = client.post("/lms/auth/refresh", headers={"Origin": ORIGIN, "X-LMS-Client": "web"}, cookies={REFRESH_COOKIE: cookie})
    assert r.status_code == 200, r.text
