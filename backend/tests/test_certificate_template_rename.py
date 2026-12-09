"""A certificate template can be renamed (on the Kanvas Certificates page, and by a tenant for its own templates). A rename is
an edit like any other: it is saved as a new version of the template (new id, same certificate_id), so courses and issued
certificates are untouched and only the new version carries the new name."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from tests.conftest import use_certificate
from app import models as lm
from app.repositories import certificates as cert_repo
from app.services import certificate_templates as tenant_service
from app.services import certificates as cert_service
from app.schemas.certificates import CertificateTemplateUpdate

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
DEFAULT = "Default (no template)"
GOLD, ACME_AWARD, BETA_BADGE = 1, 2, 3
CID = {i: uuid.UUID(int=i) for i in range(1, 5)}  # each template's certificate_id


@pytest.fixture()
def templates(db, world):
    """Kanvas: Gold, and the default; Acme's own: Acme Award; Beta's own: Beta Badge."""
    db.add_all([
        m.CertificateTemplate(id=GOLD, certificate_id=CID[GOLD], name="Gold", tenant_id=world.acme, is_tenant_creation=True, colors=COLORS, status="Active", signatures=[], signature_details=[], layout="modern"),
        m.CertificateTemplate(id=ACME_AWARD, certificate_id=CID[ACME_AWARD], name="Acme Award", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.acme, is_tenant_creation=True),
        m.CertificateTemplate(id=BETA_BADGE, certificate_id=CID[BETA_BADGE], name="Beta Badge", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.beta, is_tenant_creation=True),
        m.CertificateTemplate(id=4, certificate_id=CID[4], name=DEFAULT, colors=COLORS, status="Active", signatures=[], signature_details=[]),
    ])
    db.commit()


def rename(client, template: int, name: str):
    return client.put(f"/lms/certificate-templates/{CID[template]}", json={"name": name})


def versions(db, template: int) -> list[m.CertificateTemplate]:
    db.expire_all()
    return list(db.scalars(select(m.CertificateTemplate).where(m.CertificateTemplate.certificate_id == CID[template]).order_by(m.CertificateTemplate.version)))


# ------------------------------------------------------------------ the Kanvas Certificates page
def test_the_kanvas_page_renames_a_template_as_a_new_version(api, world, templates, db):
    r = rename(api(world.admin_id), GOLD, "Gold Standard")
    body = r.json()
    assert r.status_code == 200 and body["name"] == "Gold Standard"
    assert body["certificateId"] == str(CID[GOLD]) and body["version"] == 2 and body["id"] != GOLD
    old, new = versions(db, GOLD)
    assert (old.id, old.name, old.is_active) == (GOLD, "Gold", False)  # the old version is kept, as it was, but switched off
    assert (new.id, new.name, new.is_active) == (body["id"], "Gold Standard", True)


def test_the_name_is_trimmed(api, world, templates):
    assert rename(api(world.admin_id), GOLD, "  Gold Standard  ").json()["name"] == "Gold Standard"


def test_a_name_sent_as_null_or_left_out_keeps_the_name(api, world, templates):
    client = api(world.admin_id)
    url = f"/lms/certificate-templates/{CID[GOLD]}"
    assert client.put(url, json={"name": None, "layout": "elegant"}).json()["name"] == "Gold"
    assert client.put(url, json={"layout": "sidebar"}).json()["name"] == "Gold"  # the same certificate_id edits the then-active version


def add_template(db, id: int, name: str, **kw) -> int:
    """One more template (CID is extended for it), beside the ones the `templates` fixture makes."""
    CID[id] = uuid.UUID(int=id)
    db.add(m.CertificateTemplate(id=id, certificate_id=CID[id], name=name, colors=COLORS, status="Active", signatures=[], signature_details=[], **{"tenant_id": 1, "is_tenant_creation": True, **kw}))
    db.commit()
    return id


@pytest.mark.parametrize("name", ["Silver", "silver", "SILVER"])  # another active Kanvas template's name, in any case
def test_a_name_another_kanvas_template_has_is_refused(api, world, templates, db, name):
    add_template(db, 5, "Silver")
    assert rename(api(world.admin_id), GOLD, name).status_code == 409
    assert len(versions(db, GOLD)) == 1  # nothing was written


def test_an_inactive_kanvas_templates_name_is_free(api, world, templates, db):
    add_template(db, 5, "Silver", is_active=False)
    assert rename(api(world.admin_id), GOLD, "Silver").status_code == 200


def test_a_name_only_an_earlier_version_had_is_free(api, world, templates, db):
    client = api(world.admin_id)
    rename(client, ACME_AWARD, "Acme Honours")  # version 2 of Acme's template; version 1 ("Acme Award") is switched off
    assert rename(client, GOLD, "Acme Award").status_code == 200


def test_a_template_may_change_only_the_case_of_its_own_name(api, world, templates):
    assert rename(api(world.admin_id), GOLD, "GOLD").json()["name"] == "GOLD"


def test_the_name_kept_for_courses_without_a_template_is_refused(api, world, templates):
    assert rename(api(world.admin_id), GOLD, DEFAULT).status_code == 422
    assert rename(api(world.admin_id), GOLD, "default (NO template)").status_code == 422


def test_the_default_template_can_be_renamed_and_keeps_its_mark(api, world, templates, db):
    db.get(m.CertificateTemplate, 4).is_default = True
    db.commit()
    assert rename(api(world.admin_id), 4, "Standard").json()["name"] == "Standard"
    assert rename(api(world.admin_id), 4, DEFAULT).status_code == 200  # and back to the reserved name, which is its own
    assert [(t.version, t.is_active, t.is_default) for t in versions(db, 4)] == [(1, False, False), (2, False, False), (3, True, True)]


def test_a_blank_name_is_refused(api, world, templates):
    assert rename(api(world.admin_id), GOLD, "   ").status_code == 422
    assert rename(api(world.admin_id), GOLD, "").status_code == 422


# ------------------------------------------------------------------ a tenant's own templates
def test_a_tenant_renames_its_own_template_and_its_course_follows(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[ACME_AWARD]
    db.commit()
    ctx = learner(world.learner_a)
    out = tenant_service.update(ctx, None, CID[ACME_AWARD], CertificateTemplateUpdate(name="  Acme Honours "))
    assert (out.certificate_id, out.name, out.version, out.used_by) == (CID[ACME_AWARD], "Acme Honours", 2, ["Course C011"])
    assert out.id != ACME_AWARD
    db.expire_all()
    course = db.get(m.Course, world.tenant_made)
    assert course.certificate_id == CID[ACME_AWARD] and course.template.id == out.id


@pytest.mark.parametrize("name,status", [("acme honours", 409), (DEFAULT, 422), ("  ", 422)])
def test_a_tenant_cannot_take_a_used_or_reserved_name(learner, world, templates, db, name, status):
    add_template(db, 5, "Acme Honours", tenant_id=world.acme, is_tenant_creation=True)  # another of Acme's own, active
    with pytest.raises(HTTPException) as e:
        tenant_service.update(learner(world.learner_a), None, CID[ACME_AWARD], CertificateTemplateUpdate(name=name))
    assert e.value.status_code == status


def test_a_tenant_may_take_the_name_of_its_own_inactive_template(learner, world, templates, db):
    add_template(db, 5, "Acme Honours", tenant_id=world.acme, is_tenant_creation=True, is_active=False)
    assert tenant_service.update(learner(world.learner_a), None, CID[ACME_AWARD], CertificateTemplateUpdate(name="Acme Honours")).name == "Acme Honours"


# ------------------------------------------------------------------ certificates already issued
def test_an_issued_certificate_is_unchanged_by_a_rename(api, db, world, templates, monkeypatch):
    monkeypatch.setattr(
        cert_repo, "insert_if_absent",  # SQLite has no Postgres INSERT ... ON CONFLICT: a plain INSERT with the same values
        lambda session, values: session.execute(lm.LmsCertificate.__table__.insert().values(**values)).inserted_primary_key[0],
    )
    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    cert, _ = cert_service.issue_certificate(db, db.get(lm.Enrollment, world.enr_b), db.get(lm.LmsUser, world.learner_b), db.get(m.Course, world.live), 90.0)
    before = cert_service.detail_out(db, cert)
    db.commit()
    rename(api(world.admin_id), GOLD, "Gold Standard")
    db.expire_all()
    cert = db.scalars(select(lm.LmsCertificate)).one()
    assert cert.certificate_templates_id == GOLD  # still the version it was issued under
    assert cert_service.detail_out(db, cert) == before
