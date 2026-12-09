"""CORS accepts the fixed origins plus the domain (tenants.domain) of the tenant, and nothing else."""
import pytest
from fastapi.testclient import TestClient

from app.core import cors
from app import models as m
from app.main import app


@pytest.fixture()
def client(Session, monkeypatch):
    monkeypatch.setattr(cors, "ReadSessionLocal", Session)  # the middleware opens its own session
    with Session() as db:
        def tenant(id_, host, status="Active"):
            db.add(m.Tenant(id=id_, name=host or f"t{id_}", code=f"t{id_}", status=status, domain=host))
        tenant(1, "acme.localhost:5713")
        db.commit()
    return TestClient(app)


def preflight(client, origin):
    return client.options("/health", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})


@pytest.mark.parametrize("origin", [
    "http://acme.localhost:5713",
    "http://ACME.localhost:5713",  # the origin is compared case-insensitively
])
def test_active_domain_origin_is_allowed(client, origin):
    r = preflight(client, origin)
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == origin
    assert client.get("/health", headers={"Origin": origin}).headers["access-control-allow-origin"] == origin


@pytest.mark.parametrize("origin", [
    "http://unknown.localhost:5713",  # no tenant has this domain
    "http://beta.localhost:9999",  # stored with a different port
    "http://acme.localhost",  # stored with a port, sent without
    "http://acme.localhost.evil.com",
    "ftp://acme.localhost:5713",
    "http://acme.localhost:5713/path",
])
def test_other_origins_are_refused(client, origin):
    assert preflight(client, origin).status_code == 400
    assert "access-control-allow-origin" not in client.get("/health", headers={"Origin": origin}).headers


def test_changing_a_domain_takes_effect_immediately(client, Session):
    assert preflight(client, "http://acme.localhost:5713").status_code == 200
    with Session() as db:
        db.get(m.Tenant, 1).domain = "acme-new.localhost:5713"
        db.commit()
    assert preflight(client, "http://acme.localhost:5713").status_code == 400
    assert preflight(client, "http://acme-new.localhost:5713").status_code == 200


def test_suspending_a_tenant_takes_effect_immediately(client, Session):
    assert preflight(client, "http://acme.localhost:5713").status_code == 200
    with Session() as db:
        db.get(m.Tenant, 1).status = "Inactive"
        db.commit()
    assert preflight(client, "http://acme.localhost:5713").status_code == 400


def test_fixed_origins_still_work_without_any_tenant_domain(client, monkeypatch):
    from types import SimpleNamespace

    monkeypatch.setattr(cors, "get_settings", lambda: SimpleNamespace(cors_origins=["http://localhost:5174"]))
    assert preflight(client, "http://localhost:5174").status_code == 200
