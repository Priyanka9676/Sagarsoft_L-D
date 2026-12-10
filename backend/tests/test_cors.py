"""CORS accepts the origins listed in KANVAS_CORS_ORIGINS, and nothing else."""
import pytest
from fastapi.testclient import TestClient

from app.core import cors
from app.core.config import get_settings
from app.main import app

client = TestClient(app)


def preflight(origin):
    return client.options("/health", headers={"Origin": origin, "Access-Control-Request-Method": "GET"})


def test_a_listed_origin_is_allowed():
    origin = get_settings().cors_origins[0]
    assert preflight(origin).status_code == 200
    assert client.get("/health", headers={"Origin": origin}).headers["access-control-allow-origin"] == origin


@pytest.mark.parametrize("origin", [
    "http://unknown.localhost:5713",
    "http://localhost.evil.com",
    "ftp://localhost:5173",
])
def test_other_origins_are_refused(origin):
    assert preflight(origin).status_code == 400
    assert "access-control-allow-origin" not in client.get("/health", headers={"Origin": origin}).headers


def test_the_cookie_flows_use_the_same_list(monkeypatch):
    monkeypatch.setattr(get_settings(), "cors_origins", ["http://localhost:5174"])
    assert cors.is_allowed_origin("http://localhost:5174") is True
    assert cors.is_allowed_origin("http://localhost:5175") is False
