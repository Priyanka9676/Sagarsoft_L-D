"""Certificate designs (a template's `layout`): saved with the template and carried to both apps, which draw it
(on screen and in the downloaded PDF) from the certificate details alone."""
from __future__ import annotations

from datetime import datetime
from types import SimpleNamespace

import pytest

from app import models as m
from tests.conftest import use_certificate
from app.services import certificates as service

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
CERT = SimpleNamespace(
    number="LMS-0001", learner_name="Ann Learner", course_name="Safety at Work", score=90, issued_at=datetime(2026, 10, 1), valid_until=None,
    tenant_id=1, certificate_templates_id=1,
)


def image_url(certificate_id, name: str) -> str:
    """How a template's stored picture is given to the apps (services/certificate_images.py)."""
    return f"/certificate-templates/{certificate_id}/images/{name}"


def body(**extra) -> dict:
    return {"name": "Designed", "colors": COLORS, "signatures": ["HR"], "signatureDetails": [{"enabled": True, "title": "HR", "name": "Asha"}], **extra}


def template(db, layout: str | None) -> m.CertificateTemplate:
    t = m.CertificateTemplate(name="Designed", logo="Text logo", colors=COLORS, status="Active", signatures=["HR"], signature_details=[])
    if layout is not None:
        t.layout = layout
    db.add(t)
    db.commit()
    CERT.certificate_templates_id = t.id  # the certificate under test was issued under this template
    return t


def test_a_new_template_is_classic_unless_a_design_is_picked(api, world):
    client = api(world.admin_id)
    assert client.post("/lms/certificate-templates", json=body()).json()["layout"] == "classic"
    modern = client.post("/lms/certificate-templates", json=body(name="Waves", layout="modern"))
    assert modern.status_code == 201
    assert modern.json()["layout"] == "modern"


def test_the_design_can_be_changed_and_is_listed(api, world):
    client = api(world.admin_id)
    created = client.post("/lms/certificate-templates", json=body()).json()
    changed = client.put(f"/lms/certificate-templates/{created['certificateId']}", json={"layout": "elegant"})
    assert changed.status_code == 200
    assert changed.json()["layout"] == "elegant"
    # only the new version is listed: the old one is switched off
    assert [(t["layout"], t["version"]) for t in client.get("/lms/certificate-templates").json() if t["certificateId"] == created["certificateId"]] == [("elegant", 2)]


def test_an_unknown_design_is_refused(api, world):
    client = api(world.admin_id)
    assert client.post("/lms/certificate-templates", json=body(layout="fancy")).status_code == 422
    created = client.post("/lms/certificate-templates", json=body()).json()
    assert client.put(f"/lms/certificate-templates/{created['certificateId']}", json={"layout": "fancy"}).status_code == 422


@pytest.mark.parametrize("layout", ["classic", "modern", "elegant", "corporate", "minimal", "sidebar"])
def test_the_lms_design_carries_the_layout(db, layout):
    t = template(db, layout)
    assert service.design_for(db, t.id).layout == layout


def test_an_unknown_stored_design_draws_the_classic_one(db):
    t = template(db, "retro")  # a hand-edited row
    assert service.design_for(db, t.id).layout == "classic"
    assert service.design_for(db, 999_999).layout == "classic"  # no such template


def test_a_template_draws_only_its_own_tenant_logo(db, world, learner):
    from app.services import courses as courses_service

    t = template(db, "classic")
    use_certificate(db, world.live, t.certificate_id)
    db.commit()
    assert courses_service.content_certificate_sample(learner(world.learner_a), world.live).tenant_logo_url is None  # none set: none drawn
    t.tenant_logo = "d" * 32 + ".png"
    db.commit()
    sample = courses_service.content_certificate_sample(learner(world.learner_a), world.live)
    assert sample.tenant_logo_url == image_url(t.certificate_id, "d" * 32 + ".png")


def test_the_default_template_draws_the_tenants_branding_logo_and_never_a_tenant_logo(db, monkeypatch):
    from app.services import branding

    t = template(db, "classic")
    t.is_default, t.tenant_logo = True, "d" * 32 + ".png"  # a tenant logo left on the default row is ignored
    db.commit()
    monkeypatch.setattr(branding, "default_certificate_logo_url", lambda _db, _tenant_id: "/api/brands/20?image=x.png")
    assert service.detail_out(db, CERT).tenant_logo_url == "/api/brands/20?image=x.png"
    monkeypatch.setattr(branding, "default_certificate_logo_url", lambda _db, _tenant_id: None)
    assert service.detail_out(db, CERT).tenant_logo_url is None  # no branding: no tenant logo at all


def test_a_certificate_issued_under_an_earlier_version_of_the_default_is_still_a_default_one(db):
    old = template(db, "classic")  # the version the certificate was issued under: no longer marked, no longer active
    old.is_active, old.tenant_logo = False, "d" * 32 + ".png"
    db.add(m.CertificateTemplate(
        certificate_id=old.certificate_id, version=2, name=old.name, colors=COLORS, status="Active", signatures=[], signature_details=[],
        is_default=True,
    ))
    db.commit()
    assert service.design_for(db, old.id).is_default is True
    assert service.detail_out(db, CERT).tenant_logo_url is None


def test_no_other_template_ever_draws_the_brands_logo(db, world, brand_logo):
    default = m.CertificateTemplate(name="Default", colors=COLORS, status="Active", signatures=[], signature_details=[], is_default=True)
    db.add(default)
    template(db, "classic")  # not the default, and with no tenant logo of its own
    assert service.design_for(db, CERT.certificate_templates_id).is_default is False
    CERT.tenant_id = world.acme  # a tenant whose brand has a logo
    assert service.detail_out(db, CERT).tenant_logo_url is None


def test_the_template_api_keeps_the_tenant_logo(api, world):
    client = api(world.admin_id)
    created = client.post("/lms/certificate-templates", json=body(tenantLogo="e" * 32 + ".png")).json()
    assert created["tenantLogo"] == image_url(created["certificateId"], "e" * 32 + ".png")
    cleared = client.put(f"/lms/certificate-templates/{created['certificateId']}", json={"tenantLogo": None})
    assert cleared.status_code == 200 and cleared.json()["tenantLogo"] is None


# ------------------------------------------------------------------ the details both apps draw a certificate from
def test_a_course_sample_certificate_carries_its_design_and_the_templates_tenant_logo(db, world, learner):
    from app.services import courses as courses_service

    t = template(db, "elegant")
    t.tenant_logo = "d" * 32 + ".png"
    use_certificate(db, world.live, t.certificate_id)
    db.commit()
    sample = courses_service.content_certificate_sample(learner(world.learner_a), world.live)
    assert (sample.layout, sample.learner_name, sample.course_name) == ("elegant", "Sample Learner", "Course C010")
    assert sample.tenant_logo_url == image_url(t.certificate_id, "d" * 32 + ".png")
    assert sample.number == "ACME-CERTIFICATE-NUMBER"


def test_a_course_without_a_template_samples_the_classic_default(world, learner):
    from app.services import courses as courses_service

    sample = courses_service.content_certificate_sample(learner(world.learner_a), world.live)
    assert sample.layout == "classic" and sample.tenant_logo_url is None


def test_a_course_not_assigned_to_the_tenant_has_no_sample(world, learner):
    from fastapi import HTTPException

    from app.services import courses as courses_service

    with pytest.raises(HTTPException) as err:
        courses_service.content_certificate_sample(learner(world.learner_a), world.spare)
    assert err.value.status_code == 404


@pytest.mark.parametrize("layout", ["corporate", "minimal", "sidebar"])
def test_the_left_aligned_designs_can_be_saved(api, world, layout):
    client = api(world.admin_id)
    created = client.post("/lms/certificate-templates", json=body(name=f"T {layout}", layout=layout))
    assert created.status_code == 201 and created.json()["layout"] == layout


def test_the_details_carry_the_whole_design(db):
    t = template(db, "sidebar")
    t.title_text, t.intro_text, t.show_pass_score, t.background_image = "Certificate of Merit", "Awarded to", False, "f" * 32 + ".jpg"
    t.signature_details = [{"enabled": True, "title": "HR", "name": "Asha", "image": "a" * 32 + ".png"}]
    db.commit()
    out = service.detail_out(db, CERT)
    assert (out.number, out.learner_name, out.course_name, out.score) == ("LMS-0001", "Ann Learner", "Safety at Work", 90.0)
    assert (out.layout, out.colors, out.logo, out.background_image) == ("sidebar", COLORS, "Text logo", image_url(t.certificate_id, "f" * 32 + ".jpg"))
    assert (out.title_text, out.intro_text, out.show_pass_score) == ("Certificate of Merit", "Awarded to", False)
    assert [(s.title, s.name, s.image) for s in out.signers] == [("HR", "Asha", image_url(t.certificate_id, "a" * 32 + ".png"))]


def test_a_template_without_wording_gets_the_standard_wording(db):
    t = template(db, "classic")
    t.title_text, t.intro_text = "", ""
    db.commit()
    out = service.detail_out(db, CERT)
    assert (out.title_text, out.intro_text) == (service.DEFAULT_TITLE, service.DEFAULT_INTRO)


def test_the_company_default_logo_is_sent_as_the_uploaded_image(db, monkeypatch):
    from app.services import course_covers

    design = service.CertificateDesign()  # logo: "Company Default"
    monkeypatch.setattr(course_covers, "read_default_logo", lambda: "c" * 32 + ".png")
    assert service.detail_out(db, CERT, design).logo == "c" * 32 + ".png"
    monkeypatch.setattr(course_covers, "read_default_logo", lambda: None)
    assert service.detail_out(db, CERT, design).logo is None  # the apps draw their built-in Kanvas logo


# ------------------------------------------------------------------ the default certificate's top-right logo = the tenant's brand (Admin Panel > Branding)
@pytest.fixture()
def brand_logo(db, world, monkeypatch):
    """Acme is on a brand with a logo (its file exists); Beta is on a brand without one; Gamma has no brand."""
    from app.services import branding

    monkeypatch.setattr(branding, "_brand_logo_exists", lambda brand_id, name: True)
    db.add_all([
        m.Brand(id=20, display_name="Acme Brand", short_name="AB", logo_url="acme-logo.png", primary_color="#111111", secondary_color="#222222"),
        m.Brand(id=21, display_name="Beta Brand", short_name="BB", logo_url=None, primary_color="#111111", secondary_color="#222222"),
    ])
    db.flush()
    db.get(m.Tenant, world.acme).brand_id = 20
    db.get(m.Tenant, world.beta).brand_id = 21
    db.commit()


def test_the_default_certificate_logo_is_the_tenants_brand_logo(db, world, brand_logo):
    from app.services import branding

    assert branding.default_certificate_logo_url(db, world.acme) == "/api/brands/20?image=acme-logo.png"
    assert branding.default_certificate_logo_url(db, world.beta) is None  # a brand without a logo: nothing drawn
    assert branding.default_certificate_logo_url(db, world.gamma) is None  # no brand at all


def test_an_inactive_brand_or_a_missing_logo_file_draws_nothing(db, world, brand_logo, monkeypatch):
    from app.services import branding

    db.get(m.Brand, 20).is_active = False
    db.commit()
    assert branding.default_certificate_logo_url(db, world.acme) is None
    db.get(m.Brand, 20).is_active = True
    db.commit()
    monkeypatch.setattr(branding, "_brand_logo_exists", lambda brand_id, name: False)
    assert branding.default_certificate_logo_url(db, world.acme) is None


def test_the_tenant_course_preview_of_the_default_certificate_draws_the_brand_logo(db, world, learner, brand_logo):
    from app.services import courses as courses_service

    default = template(db, "classic")
    default.is_default = True
    db.commit()
    sample = courses_service.content_certificate_sample(learner(world.learner_a), world.live)
    assert sample.tenant_logo_url == "/api/brands/20?image=acme-logo.png"
