"""One application, one tenant: sign-in and branding on any host, and the administration moved here from the Super Admin."""
from __future__ import annotations

import io
from datetime import datetime, timedelta

import pytest
from PIL import Image

from app.core import cors
from app import models as m
from app.core.config import get_settings
from app import models as lm
from app.core.security import REFRESH_COOKIE
from app.core.security import hash_password
from app.services import course_covers
from app.core.utils import utcnow

ORIGIN = "http://localhost:5174"
PASSWORD = "Str0ng!Passw0rd#1"
BRAND = {"displayName": "Sagarsoft LMS", "shortName": "Sagarsoft", "primaryColor": "#112233"}


@pytest.fixture()
def one_tenant(Session, public_client, monkeypatch):
    monkeypatch.setattr(cors, "ReadSessionLocal", Session)
    monkeypatch.setattr(get_settings(), "cors_origins", [])
    with Session() as db:
        db.add(m.Tenant(id=1, name="Sagarsoft", code="SAGARSOFT", status="Active", domain="localhost:5174"))
        db.add(lm.Role(id=1, code="admin", name="Admin"))
        db.add(lm.LmsUser(id=1, tenant_id=1, name="Asha", email="a@x.io", employee_code="A-1",
                          password_hash=hash_password(PASSWORD), role_id=1, is_active=True))
        db.commit()
    return public_client


def login(client, password=PASSWORD, origin=ORIGIN):
    headers = {"Origin": origin} if origin else {}
    return client.post("/lms/auth/login", json={"identifier": "a@x.io", "password": password}, headers=headers)


# ------------------------------------------------------------------ sign-in and branding
def test_signing_in_needs_no_registered_domain(one_tenant):
    assert login(one_tenant).status_code == 200
    assert login(one_tenant, origin=None).status_code == 200


def test_an_origin_that_is_not_allowed_still_cannot_use_the_cookie_flow(one_tenant, monkeypatch):
    monkeypatch.setattr(get_settings(), "cors_origins", ["http://localhost:5173"])
    assert login(one_tenant).status_code == 200  # the tenant's own domain
    assert login(one_tenant, origin="http://evil.example").status_code == 403


def test_signing_in_before_setup_says_so(public_client, Session, monkeypatch):
    monkeypatch.setattr(cors, "ReadSessionLocal", Session)
    assert login(public_client, origin=None).status_code == 503


def test_every_host_shows_the_one_brand(one_tenant, Session):
    with Session() as db:
        db.add(m.Brand(id=5, display_name="Sagarsoft LMS", short_name="SS", primary_color="#112233", secondary_color="#ffffff"))
        db.get(m.Tenant, 1).brand_id = 5
        db.commit()
    for host in ("localhost:5174", "10.0.0.5", "lms.example.com"):
        body = one_tenant.get("/api/brands/by-host", params={"host": host}).json()
        assert (body["isUserDomainActive"], body["displayName"], body["tenantName"]) == (True, "Sagarsoft LMS", "Sagarsoft")


def test_before_setup_there_is_no_brand(public_client):
    assert public_client.get("/api/brands/by-host", params={"host": "x"}).json()["isUserDomainActive"] is False


@pytest.mark.parametrize("path", ["/api/tenants", "/api/plans", "/api/auth/login", "/api/platform-users", "/api/payment-links", "/api/courses"])
def test_the_super_admin_api_is_gone(public_client, path):
    assert public_client.get(path).status_code in (404, 405)


# ------------------------------------------------------------------ sign-in rules (from the environment)
@pytest.mark.parametrize("path", ["/lms/app-settings", "/lms/app-settings/reset", "/lms/system-health"])
def test_app_settings_and_system_health_are_gone(public_client, path):
    assert public_client.get(path).status_code == 404


def test_the_login_attempts_setting_locks_the_account(one_tenant, monkeypatch):
    monkeypatch.setattr(get_settings(), "lms_max_login_attempts", 2)
    assert [login(one_tenant, password="wrong").status_code for _ in range(2)] == [401, 401]
    assert login(one_tenant).status_code == 423


def test_the_session_lifetime_is_the_refresh_token_days(one_tenant, Session, monkeypatch):
    monkeypatch.setattr(get_settings(), "lms_refresh_token_days", 1)
    r = login(one_tenant)
    cookie = next(c for c in r.headers.get_list("set-cookie") if c.startswith(REFRESH_COOKIE))
    assert "Max-Age=86400" in cookie
    with Session() as db:
        left = db.query(lm.RefreshToken).one().expires_at - utcnow()
    assert timedelta(hours=23, minutes=59) < left <= timedelta(days=1)


# ------------------------------------------------------------------ categories
def test_categories_are_listed_in_framework_order_with_their_course_count(api, world, db):
    db.add_all([
        m.CourseCategory(name="Ten", type="Function-based", code="B10"), m.CourseCategory(name="Two", type="Function-based", code="B2"),
        m.CourseCategory(name="Safety", type="Organization-wide", code="A3"),
    ])
    db.commit()
    rows = api(world.admin_id).get("/lms/course-categories").json()
    assert [r["code"] for r in rows] == ["A3", "B2", "B10"]
    assert rows[0]["courseCount"] == 2 and rows[1]["courseCount"] == 0  # Acme's two courses are Organization-wide


def test_a_category_is_added_changed_and_switched_off(api, world, db):
    client = api(world.admin_id)
    made = client.post("/lms/course-categories", json={"name": " Safety ", "type": "Organization-wide", "code": "A3"})
    assert made.status_code == 201 and made.json()["name"] == "Safety"
    url = f"/lms/course-categories/{made.json()['id']}"
    changed = client.patch(url, json={"code": None, "description": "Stay safe", "status": "Inactive"}).json()
    assert (changed["code"], changed["description"], changed["status"]) == (None, "Stay safe", "Inactive")
    assert {a.action for a in db.query(lm.LmsAuditLog)} == {"course_category_created", "course_category_updated"}


def test_a_category_name_is_used_once_in_any_case(api, world):
    client = api(world.admin_id)
    client.post("/lms/course-categories", json={"name": "Safety", "type": "Organization-wide"})
    assert client.post("/lms/course-categories", json={"name": "SAFETY", "type": "Role-based"}).status_code == 409
    other = client.post("/lms/course-categories", json={"name": "Health", "type": "Organization-wide"}).json()["id"]
    assert client.patch(f"/lms/course-categories/{other}", json={"name": "safety"}).status_code == 409
    assert client.patch("/lms/course-categories/999", json={"name": "x"}).status_code == 404


# ------------------------------------------------------------------ audit log
@pytest.fixture()
def entries(db, world):
    def entry(days_ago, action, entity_type, **kw):
        db.add(lm.LmsAuditLog(tenant_id=kw.pop("tenant_id", world.acme), actor_user_id=world.learner_a, action=action, entity_type=entity_type,
                              created_at=datetime(2026, 12, 2, 10) - timedelta(days=days_ago), modified_at=datetime(2026, 12, 2), **kw))
    entry(0, "course_created", "course", details={"name": "X"})
    entry(5, "login", None)
    entry(9, "settings_updated", "settings")
    entry(0, "secret", "course", tenant_id=world.beta)
    db.commit()


def test_the_audit_log_lists_newest_first_with_who_did_it(api, world, entries):
    body = api(world.admin_id).get("/lms/audit-log").json()
    assert [i["action"] for i in body["items"]] == ["course_created", "login", "settings_updated"]
    assert body["items"][0]["performedBy"] == "Ann" and body["items"][0]["details"] == {"name": "X"}
    assert (body["total"], body["entityTypes"]) == (3, ["course", "settings"])


@pytest.mark.parametrize("query, actions", [
    ("q=course created", ["course_created"]), ("q=ann", ["course_created", "login", "settings_updated"]),
    ("entityType=settings", ["settings_updated"]), ("dateFrom=2026-11-25&dateTo=2026-11-28", ["login"]), ("q=100%25", []),
])
def test_the_audit_log_is_searched_and_filtered(api, world, entries, query, actions):
    assert [i["action"] for i in api(world.admin_id).get(f"/lms/audit-log?{query}").json()["items"]] == actions


def test_the_audit_log_is_paged_and_a_backwards_range_is_refused(api, world, entries):
    client = api(world.admin_id)
    page = client.get("/lms/audit-log?page=1&pageSize=5").json()
    assert (page["page"], page["pageSize"], page["total"]) == (1, 5, 3)
    assert client.get("/lms/audit-log?dateFrom=2026-12-02&dateTo=2026-12-01").status_code == 422


def test_the_audit_log_is_exported_and_that_is_audited(api, world, entries, db):
    from openpyxl import load_workbook

    client = api(world.admin_id)
    r = client.get("/lms/audit-log/export?entityType=course")
    rows = list(load_workbook(io.BytesIO(r.content)).active.values)
    assert rows[0][0] == "Date & Time" and len(rows) == 2 and rows[1][1] == "Course created"
    assert db.query(lm.LmsAuditLog).filter_by(action="audit_log_exported").one().details["entries"] == 1
    assert client.get("/lms/audit-log/export?format=csv").headers["content-type"].startswith("text/csv")


# ------------------------------------------------------------------ branding
def test_the_brand_is_made_on_the_first_save_and_shown_on_the_login_page(api, world, db):
    client = api(world.admin_id)
    assert client.get("/lms/brand").json() is None
    saved = client.put("/lms/brand", json={**BRAND, "loginHeadline": "Welcome"})
    assert saved.status_code == 200 and saved.json()["secondaryColor"] == "#ffffff"
    db.expire_all()
    assert db.get(m.Tenant, world.acme).brand_id == saved.json()["id"]
    assert client.get("/api/brands/by-host", params={"host": "any"}).json()["loginHeadline"] == "Welcome"


def test_saving_again_changes_the_same_brand(api, world, db):
    client = api(world.admin_id)
    first = client.put("/lms/brand", json={**BRAND, "secondaryColor": "#445566"}).json()["id"]
    again = client.put("/lms/brand", json={**BRAND, "primaryColor": "#abcdef"}).json()
    assert (again["id"], again["primaryColor"], again["secondaryColor"]) == (first, "#abcdef", "#445566")
    assert db.query(lm.LmsAuditLog).filter_by(action="brand_updated").one().details["changed"] == ["primary colour"]


def png(size) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, "PNG")
    return buf.getvalue()


def test_a_brand_logo_is_uploaded_saved_and_served(api, world, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "branding_dir", str(tmp_path))
    client = api(world.admin_id)
    up = client.post("/lms/brand/images?kind=logo", files={"file": ("logo.png", png((600, 160)), "image/png")})
    assert up.status_code == 201
    logo = client.put("/lms/brand", json={**BRAND, "logoUrl": up.json()["url"]}).json()["logoUrl"]
    assert client.get(logo).status_code == 200
    wrong_size = client.post("/lms/brand/images?kind=logo", files={"file": ("logo.png", png((10, 10)), "image/png")})
    assert wrong_size.status_code == 422


# ------------------------------------------------------------------ certificates
def test_the_default_certificate_logo_is_set_and_removed(api, world, tmp_path, monkeypatch):
    monkeypatch.setattr(get_settings(), "course_covers_dir", str(tmp_path))
    client = api(world.admin_id)
    r = client.post("/lms/certificate-templates/default-logo", files={"file": ("l.png", png((200, 80)), "image/png")})
    assert r.status_code == 201 and r.json()["logo"] == course_covers.read_default_logo()
    assert client.delete("/lms/certificate-templates/default-logo").status_code == 204
    assert client.get("/lms/certificate-templates/default-logo").json()["logo"] is None


def test_the_tenant_sees_and_edits_the_default_template_but_cannot_switch_it_off(api, world, db):
    t = m.CertificateTemplate(name="Default (no template)", colors=["#111111", "#222222", "#333333"], status="Active", is_default=True)
    db.add(t)
    db.commit()
    client, cid = api(world.admin_id), t.certificate_id
    assert [x["isDefault"] for x in client.get("/lms/certificate-templates").json()] == [True]
    assert client.put(f"/lms/certificate-templates/{cid}", json={"layout": "modern"}).json()["layout"] == "modern"
    off = client.put(f"/lms/certificate-templates/{cid}", json={"status": "Inactive", "reason": "not needed"})
    assert off.status_code == 409


# ------------------------------------------------------------------ privileges
@pytest.mark.parametrize("method, path", [
    ("get", "/lms/audit-log"), ("get", "/lms/audit-log/export"), ("get", "/lms/brand"), ("put", "/lms/brand"),
    ("post", "/lms/brand/images"), ("post", "/lms/course-categories"), ("patch", "/lms/course-categories/1"),
    ("post", "/lms/certificate-templates/default-logo"), ("delete", "/lms/certificate-templates/default-logo"),
])
def test_administration_needs_settings_manage(admin_client, method, path):
    assert getattr(admin_client("content.view", "learning.view"), method)(path).status_code == 403


def test_course_authors_may_read_the_categories(admin_client):
    assert admin_client("content.view").get("/lms/course-categories").status_code == 200
