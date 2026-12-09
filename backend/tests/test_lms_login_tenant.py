"""LMS login is scoped to the tenant of the domain (Origin) the request comes from."""
import jwt
import pytest
from fastapi.testclient import TestClient

from app.core import cors
from app import models as m
from app.core.config import get_settings
from app import models as lm
from app.core.database import get_db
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
            m.Tenant(id=3, name="C", code="c", status="Inactive", domain="c.localhost:5713"),
        ])
        db.add(lm.Role(id=1, code="employee", name="Employee"))
        for id_, tenant, name in ((1, 1, "a"), (2, 2, "b")):
            db.add(lm.LmsUser(
                id=id_, tenant_id=tenant, name=name.upper(), email=f"{name}@x.io", employee_code=f"E-{name.upper()}",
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
    yield TestClient(app)
    app.dependency_overrides.clear()


def login(client, identifier, password=PASSWORD, origin=A_ORIGIN):
    headers = {"Origin": origin} if origin else {}
    return client.post("/lms/auth/login", json={"identifier": identifier, "password": password}, headers=headers)


def user(Session, id_):
    with Session() as db:
        return db.get(lm.LmsUser, id_)


def test_own_tenant_user_logs_in(client):
    r = login(client, "a@x.io")
    assert r.status_code == 200, r.text
    s = get_settings()
    claims = jwt.decode(r.json()["accessToken"] if "accessToken" in r.json() else r.json()["access_token"],
                        s.lms_jwt_secret, algorithms=[s.lms_jwt_algorithm], audience=s.lms_jwt_audience)
    # the one JWT names the user and their role; the application has one tenant, so there is no tenant claim
    assert claims["role"] == "employee" and "tid" not in claims
    assert r.json()["user"]["roleName"] == "Employee"


def test_own_tenant_employee_code_logs_in(client):
    assert login(client, "E-A").status_code == 200


def test_unknown_email_does_not_exist(client):
    r = login(client, "nobody@x.io")
    assert (r.status_code, r.json()["detail"]) == (404, "Email does not exist.")


@pytest.mark.parametrize("identifier", ["E-B", "NOPE"])
def test_other_tenant_or_unknown_code_is_employee_details_not_found(client, identifier):
    r = login(client, identifier)
    assert (r.status_code, r.json()["detail"]) == (404, "Employee details not found.")


def test_an_email_of_another_tenant_does_not_exist_here(client):
    r = login(client, "b@x.io")
    assert (r.status_code, r.json()["detail"]) == (404, "Email does not exist.")


def test_wrong_password_still_counts_and_locks_in_own_tenant(client, Session):
    limit = get_settings().lms_max_login_attempts
    for _ in range(limit):
        assert login(client, "a@x.io", password="wrong").status_code == 401
    assert user(Session, 1).locked_until is not None
    assert login(client, "a@x.io").status_code == 423
