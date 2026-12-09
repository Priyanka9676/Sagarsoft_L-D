"""GET /api/brands/by-host?host=...: the public branding of the domain the visitor is on."""
import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.core.database import get_read_db
from app.main import app


def seed_tenant(db, id_, host, *, brand=True, status="Active", **brand_kw):
    """A tenant served from `host` and (unless brand=False) with its own brand, linked through tenants.brand_id."""
    if brand:
        fields = {"display_name": f"{host} LMS", "short_name": host, "primary_color": "#112233", "secondary_color": "#ffffff", **brand_kw}
        db.add(m.Brand(id=id_, **fields))
    db.add(m.Tenant(id=id_, name=f"Tenant {id_}", code=f"t{id_}", status=status, domain=host, brand_id=id_ if brand else None))


@pytest.fixture()
def client(Session):
    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    with Session() as db:
        seed_tenant(db, 1, "acme.localhost", accent_color="#ff0000", login_headline="Welcome", login_feature_points=["Fast", "Safe"])
        seed_tenant(db, 2, "beta.localhost:5713")
        seed_tenant(db, 6, "suspended.localhost", status="Inactive")
        seed_tenant(db, 7, "nobrand.localhost", brand=False)
        db.commit()
    app.dependency_overrides[get_read_db] = _db
    yield TestClient(app)
    app.dependency_overrides.clear()


def get(client, host):
    return client.get("/api/brands/by-host", params={"host": host})


def test_returns_the_brand_in_camel_case_without_internal_fields(client):
    r = get(client, "acme.localhost")
    assert r.status_code == 200
    body = r.json()
    assert body["isUserDomainActive"] is True
    assert body["brandId"] == 1
    assert body["host"] == "acme.localhost"
    assert body["displayName"] == "acme.localhost LMS"
    assert body["tenantName"] == "Tenant 1"  # the tenant's own name, apart from the brand's display name
    assert body["primaryColor"] == "#112233"
    assert body["accentColor"] == "#ff0000"
    assert body["loginHeadline"] == "Welcome"
    assert body["loginFeaturePoints"] == ["Fast", "Safe"]
    assert body["logoUrl"] is None
    assert body["loginPage"] is None  # never saved: the tenant app's default layout
    for internal in ("id", "tenantId", "isActive", "createdAt", "updatedAt", "createdBy", "modifiedBy"):
        assert internal not in body
    assert r.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("host", ["acme.localhost", "ACME.localhost", "  acme.localhost ", "beta.localhost:5713"])
def test_matches_the_stored_host_ignoring_case_and_surrounding_spaces(client, host):
    assert get(client, host).json()["isUserDomainActive"] is True


def test_host_is_required(client):
    assert client.get("/api/brands/by-host").status_code == 422


def test_needs_no_authentication(client):
    # no Authorization header, no cookie
    assert get(client, "acme.localhost").status_code == 200


@pytest.mark.parametrize("stored", [
    ["Fast", "Safe"],
    {"1": "Fast", "2": "Safe", "10": "Last"},  # an object is returned exactly as stored
    None,
])
def test_login_feature_points_are_returned_exactly_as_stored(client, Session, stored):
    with Session() as db:
        db.get(m.Brand, 1).login_feature_points = stored
        db.commit()
    r = get(client, "acme.localhost")
    assert r.status_code == 200
    assert r.json()["loginFeaturePoints"] == stored


# ---------------------------------------------------------------------------------------------------- brand images
PNG_BYTES = bytes.fromhex("89504e470d0a1a0a") + b"0000"


@pytest.fixture()
def branding_dir(tmp_path, monkeypatch):
    """<branding_dir>/1/ holds acme's files; brand 2 has no folder at all."""
    from app.core.config import get_settings
    monkeypatch.setattr(get_settings(), "branding_dir", str(tmp_path / "branding"))
    folder = tmp_path / "branding" / "1"
    folder.mkdir(parents=True)
    (folder / "acme-logo.png").write_bytes(PNG_BYTES)
    (folder / "acme-favicon.svg").write_bytes(b"<svg/>")
    (folder / "notes.txt").write_text("not an image")
    (folder / "sub").mkdir()
    (tmp_path / "branding" / "secret.png").write_bytes(b"x")
    return tmp_path / "branding"


def test_by_host_returns_the_stored_image_file_names_and_the_brand_id(client, branding_dir, Session):
    with Session() as db:
        brand = db.get(m.Brand, 1)
        brand.logo_url = "acme-logo.png"
        brand.favicon_url = "acme-favicon.svg"
        db.commit()
    body = get(client, "acme.localhost").json()
    assert body["brandId"] == 1
    assert body["logoUrl"] == "acme-logo.png"  # just the file name: no URL
    assert body["faviconUrl"] == "acme-favicon.svg"
    # the client builds the request from brandId + file name
    r = client.get(f"/api/brands/{body['brandId']}", params={"image": body["logoUrl"]})
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"


def test_image_routes_need_no_auth_and_serve_the_file(client, branding_dir):
    r = client.get("/api/brands/1", params={"image": "acme-logo.png"})
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.content == PNG_BYTES
    svg = client.get("/api/brands/1", params={"image": "acme-favicon.svg"})
    assert svg.headers["content-type"] == "image/svg+xml"
    assert "sandbox" in svg.headers["content-security-policy"]


def test_an_unknown_brand_serves_nothing(client, branding_dir):
    assert client.get("/api/brands/999", params={"image": "acme-logo.png"}).status_code == 404
    assert client.get("/api/brands/2", params={"image": "acme-logo.png"}).status_code == 404  # brand 2 has no such file


@pytest.mark.parametrize("brand_id", [0, -1, "abc"])
def test_a_brand_id_must_be_a_positive_integer(client, branding_dir, brand_id):
    assert client.get(f"/api/brands/{brand_id}", params={"image": "acme-logo.png"}).status_code == 422


def test_an_inactive_brand_serves_nothing(client, branding_dir, Session):
    with Session() as db:
        db.get(m.Brand, 1).is_active = False
        db.commit()
    assert client.get("/api/brands/1", params={"image": "acme-logo.png"}).status_code == 404


@pytest.mark.parametrize("image", [
    "missing.png",
    "notes.txt",  # not an image
    "sub",
    "../secret.png",
    "..\\secret.png",  # a backslash, not a path separator
    "%2e%2e/secret.png",
    "1/acme-logo.png",
    ".hidden.png",
    "/etc/passwd",
])
def test_anything_but_a_plain_image_name_in_the_brand_folder_is_404(client, branding_dir, image):
    assert client.get("/api/brands/1", params={"image": image}).status_code == 404


def test_brand_image_without_image_param_is_rejected_and_by_host_still_routes(client, branding_dir):
    assert client.get("/api/brands/1").status_code == 422
    assert client.get("/api/brands/by-host", params={"host": "acme.localhost"}).status_code == 200
