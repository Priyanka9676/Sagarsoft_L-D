"""Which certificate a course issues and previews in a tenant: a course Kanvas made (is_tenant_creation false) uses the
TENANT's certificate_id (Tenant.certificate_id, set by Super Admin); a course the tenant made itself (is_tenant_creation true)
uses the COURSE's own certificate_id. The tenant LMS course outputs carry both ids and the flag."""
from __future__ import annotations

import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app import models as m
from app import models as lm
from app.repositories import certificates as cert_repo
from app.services.authoring import course_out
from app.schemas.learning import ContentCourseOut, CourseDetailOut, CourseOut
from app.services import certificates as cert_service
from app.services import courses as courses_service
from app.services import certificate_template_ref as ref

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
DEFAULT = "Default (no template)"


@pytest.fixture()
def templates(db):
    db.add_all([
        m.CertificateTemplate(name=DEFAULT, colors=COLORS, status="Active", signatures=[], signature_details=[], layout="classic", is_default=True),
        m.CertificateTemplate(name="Gold", colors=COLORS, status="Active", signatures=[], signature_details=[], layout="modern"),
        m.CertificateTemplate(name="Azure", colors=COLORS, status="Active", signatures=[], signature_details=[], layout="elegant"),
    ])
    db.commit()
    return {t.name: SimpleNamespace(id=t.id, cid=t.certificate_id) for t in db.scalars(select(m.CertificateTemplate))}


@pytest.fixture()
def plain_insert(monkeypatch):
    """The suite runs on SQLite, which has no INSERT ... ON CONFLICT of the Postgres kind: a plain INSERT with the same values."""
    monkeypatch.setattr(
        cert_repo, "insert_if_absent",
        lambda db, values: db.execute(lm.LmsCertificate.__table__.insert().values(**values)).inserted_primary_key[0],
    )


def give(db, world, *, course=None, acme=None, beta=None):
    """Set the certificate of the Kanvas course (live), of the tenant-made course, and of the two tenants (None: NULL)."""
    db.get(m.Course, world.live).certificate_id = course
    db.get(m.Tenant, world.acme).certificate_id = acme
    db.get(m.Tenant, world.beta).certificate_id = beta
    db.commit()


# ------------------------------------------------------------------ the rule
def test_a_kanvas_course_uses_the_tenants_certificate(db, world, templates):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    live = db.get(m.Course, world.live)
    assert ref.certificate_id_for(db, live, world.acme) == templates["Azure"].cid
    assert ref.current_template_id(db, live, world.acme) == templates["Azure"].id


def test_the_same_kanvas_course_gives_each_tenant_its_own_certificate(db, world, templates):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid, beta=templates["Gold"].cid)
    live = db.get(m.Course, world.live)
    assert ref.current_template_id(db, live, world.acme) == templates["Azure"].id
    assert ref.current_template_id(db, live, world.beta) == templates["Gold"].id


def test_a_tenant_made_course_uses_its_own_certificate_not_the_tenants(db, world, templates):
    give(db, world, acme=templates["Azure"].cid)
    made = db.get(m.Course, world.tenant_made)
    made.certificate_id = templates["Gold"].cid
    db.commit()
    assert ref.certificate_id_for(db, made, world.acme) == templates["Gold"].cid
    assert ref.current_template_id(db, made, world.acme) == templates["Gold"].id


def test_a_tenant_without_a_certificate_uses_the_default(db, world, templates):
    give(db, world, course=templates["Gold"].cid, acme=None)  # NULL: the course's own certificate is NOT the fallback
    live = db.get(m.Course, world.live)
    assert ref.tenant_certificate_id(db, world.acme) == templates[DEFAULT].cid
    assert ref.current_template_id(db, live, world.acme) == templates[DEFAULT].id


def test_a_certificate_with_no_active_version_falls_back_to_the_default(db, world, templates):
    give(db, world, course=templates["Gold"].cid, acme=uuid.uuid4())
    assert ref.current_template_id(db, db.get(m.Course, world.live), world.acme) == templates[DEFAULT].id


def test_without_a_tenant_the_courses_own_certificate_is_used(db, world, templates):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    assert ref.current_template_id(db, db.get(m.Course, world.live)) == templates["Gold"].id


# ------------------------------------------------------------------ issuing and preview
def test_issuing_a_kanvas_course_stores_the_tenants_template(db, world, templates, plain_insert):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    cert, new = cert_service.issue_certificate(
        db, db.get(lm.Enrollment, world.enr_b), db.get(lm.LmsUser, world.learner_b), db.get(m.Course, world.live), 90.0,
    )
    assert new and cert.certificate_templates_id == templates["Azure"].id
    assert cert.number.startswith("ACME-")


def test_an_issued_certificate_keeps_its_template_when_the_tenants_certificate_changes(db, world, templates, plain_insert):
    give(db, world, acme=templates["Azure"].cid)
    cert, _ = cert_service.issue_certificate(
        db, db.get(lm.Enrollment, world.enr_b), db.get(lm.LmsUser, world.learner_b), db.get(m.Course, world.live), 90.0,
    )
    give(db, world, acme=templates["Gold"].cid)
    assert cert.certificate_templates_id == templates["Azure"].id
    assert cert_service.detail_out(db, cert).layout == "elegant"


def test_the_sample_preview_follows_the_same_rule(db, world, templates, learner):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    db.get(m.Course, world.tenant_made).certificate_id = templates["Gold"].cid
    db.commit()
    ctx = learner(world.learner_a)
    assert courses_service.content_certificate_sample(ctx, world.live).layout == "elegant"  # the tenant's
    assert courses_service.content_certificate_sample(ctx, world.tenant_made).layout == "modern"  # the course's own


# ------------------------------------------------------------------ what the tenant LMS course API returns
def test_the_content_list_returns_both_certificate_ids_and_the_flag(db, world, templates, learner):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    db.get(m.Course, world.tenant_made).certificate_id = templates["Gold"].cid
    db.commit()
    rows = {r["id"]: ContentCourseOut.model_validate(r).model_dump(by_alias=True) for r in courses_service.content_courses(learner(world.learner_a))}
    live, made = rows[world.live], rows[world.tenant_made]
    assert (live["isTenantCreation"], live["courseCertificateId"], live["tenantCertificateId"]) == (False, templates["Gold"].cid, templates["Azure"].cid)
    assert (made["isTenantCreation"], made["courseCertificateId"], made["tenantCertificateId"]) == (True, templates["Gold"].cid, templates["Azure"].cid)


def test_a_tenant_without_a_certificate_is_shown_the_default_id(db, world, templates, learner):
    give(db, world, acme=None)
    rows = courses_service.content_courses(learner(world.learner_a))
    assert {r["tenant_certificate_id"] for r in rows} == {templates[DEFAULT].cid}


def test_the_course_list_and_detail_carry_them_too(db, world, templates, learner):
    give(db, world, course=templates["Gold"].cid, acme=templates["Azure"].cid)
    ctx = learner(world.learner_a)
    listed = {c["id"]: CourseOut.model_validate(c) for c in courses_service.list_courses(ctx)}
    assert listed[world.live].course_certificate_id == templates["Gold"].cid
    assert listed[world.live].tenant_certificate_id == templates["Azure"].cid
    assert listed[world.live].is_tenant_creation is False and listed[world.tenant_made].is_tenant_creation is True
    detail = CourseDetailOut.model_validate(courses_service.get_course(ctx, world.live))
    assert (detail.is_tenant_creation, detail.course_certificate_id, detail.tenant_certificate_id) == (False, templates["Gold"].cid, templates["Azure"].cid)


def test_the_create_and_edit_response_carries_both_and_keeps_certificate_id(db, world, templates, learner):
    give(db, world, acme=templates["Azure"].cid)
    made = db.get(m.Course, world.tenant_made)
    made.certificate_id = templates["Gold"].cid
    db.commit()
    out = course_out(learner(world.learner_a), made).model_dump(by_alias=True)
    assert out["certificateId"] == out["courseCertificateId"] == templates["Gold"].cid
    assert out["tenantCertificateId"] == templates["Azure"].cid and out["isTenantCreation"] is True
    assert out["tenantCertificateName"] == "Azure"


def test_the_tenants_certificate_name_is_sent_except_for_the_default(db, world, templates, learner):
    ctx = learner(world.learner_a)
    give(db, world, acme=templates["Azure"].cid)
    assert {r["tenant_certificate_name"] for r in courses_service.list_courses(ctx)} == {"Azure"}
    give(db, world, acme=None)  # NULL -> the default template: no name, the screen shows its own default label
    assert {r["tenant_certificate_name"] for r in courses_service.list_courses(ctx)} == {None}
