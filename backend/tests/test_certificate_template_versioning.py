"""Editing a certificate template saves a NEW version: the old row is switched off (is_active false) and a new active row is
added with the same certificate_id, the next version number and a new id. Courses hold the certificate_id, so they follow
without being touched; certificates already issued hold the id of the version they were issued under and never change. Only the
active version can be edited, and the default template is edited like any other (the default mark moves to the new version).
Both APIs (the Kanvas Certificates page and a tenant's Admin Panel) do this."""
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
GOLD, ACME_AWARD, BETA_BADGE, STANDARD = 1, 2, 3, 4
CID = {i: uuid.UUID(int=i) for i in range(1, 5)}


@pytest.fixture()
def templates(db, world):
    """Kanvas: Gold, and Standard (the default); Acme's own: Acme Award; Beta's own: Beta Badge."""
    db.add_all([
        m.CertificateTemplate(id=GOLD, certificate_id=CID[GOLD], name="Gold", tenant_id=world.acme, is_tenant_creation=True, colors=COLORS, status="Active", signatures=[], signature_details=[], layout="modern"),
        m.CertificateTemplate(id=ACME_AWARD, certificate_id=CID[ACME_AWARD], name="Acme Award", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.acme, is_tenant_creation=True),
        m.CertificateTemplate(id=BETA_BADGE, certificate_id=CID[BETA_BADGE], name="Beta Badge", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.beta, is_tenant_creation=True),
        m.CertificateTemplate(id=STANDARD, certificate_id=CID[STANDARD], name="Standard", colors=COLORS, status="Active", signatures=[], signature_details=[], is_default=True),
    ])
    db.commit()


@pytest.fixture()
def plain_insert(monkeypatch):
    """SQLite has no Postgres INSERT ... ON CONFLICT: a plain INSERT with the same values."""
    monkeypatch.setattr(
        cert_repo, "insert_if_absent",
        lambda session, values: session.execute(lm.LmsCertificate.__table__.insert().values(**values)).inserted_primary_key[0],
    )


def put(client, template: int, **body):
    return client.put(f"/lms/certificate-templates/{CID[template]}", json=body)


def versions(db, template: int) -> list[m.CertificateTemplate]:
    db.expire_all()
    return list(db.scalars(select(m.CertificateTemplate).where(m.CertificateTemplate.certificate_id == CID[template]).order_by(m.CertificateTemplate.version)))


def issued(db, world):
    return cert_service.issue_certificate(db, db.get(lm.Enrollment, world.enr_b), db.get(lm.LmsUser, world.learner_b), db.get(m.Course, world.live), 90.0)


# ------------------------------------------------------------------ the Kanvas Certificates page
def test_an_update_adds_a_new_active_version_and_switches_the_old_one_off(api, world, templates, db):
    r = put(api(world.admin_id), GOLD, layout="elegant", titleText="Well done")
    body = r.json()
    assert r.status_code == 200 and body["certificateId"] == str(CID[GOLD]) and body["version"] == 2
    old, new = versions(db, GOLD)
    assert (old.id, old.version, old.is_active, old.layout, old.title_text) == (GOLD, 1, False, "modern", "CERTIFICATE OF COMPLETION")
    assert (new.id, new.version, new.is_active, new.layout, new.title_text) == (body["id"], 2, True, "elegant", "Well done")
    assert new.id not in (GOLD, ACME_AWARD, BETA_BADGE, STANDARD)  # a new id


def test_the_new_version_carries_whatever_was_not_sent(api, world, templates, db):
    put(api(world.admin_id), ACME_AWARD, layout="sidebar")
    old, new = versions(db, ACME_AWARD)
    assert (new.name, new.colors, new.status, new.tenant_id, new.is_tenant_creation, new.is_default) == (
        old.name, old.colors, old.status, old.tenant_id, old.is_tenant_creation, False)
    assert new.tenant_id is not None  # still the tenant's own template


def test_each_update_adds_one_version_and_only_the_last_is_active(api, world, templates, db):
    client = api(world.admin_id)
    for layout in ("elegant", "sidebar", "classic"):
        assert put(client, GOLD, layout=layout).status_code == 200
    rows = versions(db, GOLD)
    assert [(t.version, t.is_active) for t in rows] == [(1, False), (2, False), (3, False), (4, True)]
    assert len({t.certificate_id for t in rows}) == 1


def test_the_default_template_can_be_edited_and_the_mark_moves_to_the_new_version(api, world, templates, db):
    from app.services import certificate_template_ref as ref

    r = put(api(world.admin_id), STANDARD, layout="elegant", titleText="Well done")
    body = r.json()
    assert r.status_code == 200 and body["isDefault"] is True and body["version"] == 2
    old, new = versions(db, STANDARD)
    assert (old.is_active, old.is_default) == (False, False)  # one marked row only (the database allows no more)
    assert (new.is_active, new.is_default, new.layout, new.title_text) == (True, True, "elegant", "Well done")
    assert ref.default_template_id(db) == new.id and ref.default_certificate_id(db) == CID[STANDARD]


def test_the_default_template_can_be_renamed_and_renamed_back(api, world, templates, db):
    from app.services import certificate_template_ref as ref

    client = api(world.admin_id)
    assert put(client, STANDARD, name="Company Standard").json()["name"] == "Company Standard"
    assert put(client, STANDARD, name=ref.DEFAULT_TEMPLATE_NAME).json()["name"] == ref.DEFAULT_TEMPLATE_NAME  # the reserved name is its own
    assert put(client, GOLD, name=ref.DEFAULT_TEMPLATE_NAME).status_code == 422  # but nobody else's
    rows = versions(db, STANDARD)
    assert [(t.version, t.is_active, t.is_default) for t in rows] == [(1, False, False), (2, False, False), (3, True, True)]


def test_the_default_template_can_be_edited_again_and_again(api, world, templates, db):
    client = api(world.admin_id)
    for layout in ("elegant", "sidebar"):
        assert put(client, STANDARD, layout=layout).status_code == 200
    rows = versions(db, STANDARD)
    assert [(t.version, t.is_active, t.is_default) for t in rows] == [(1, False, False), (2, False, False), (3, True, True)]


def test_the_default_template_can_never_be_deactivated_or_have_a_tenant_logo(api, world, templates, db):
    client = api(world.admin_id)
    r = put(client, STANDARD, status="Inactive", reason="Old design")
    assert r.status_code == 409 and "default" in r.json()["detail"].lower()
    r = put(client, STANDARD, tenantLogo="a" * 32 + ".png")
    assert r.status_code == 422 and "tenant logo" in r.json()["detail"].lower()
    assert put(client, STANDARD, tenantLogo=None, layout="elegant").status_code == 200  # clearing it is fine
    rows = versions(db, STANDARD)
    assert [(t.version, t.is_active, t.status, t.tenant_logo) for t in rows] == [(1, False, "Active", None), (2, True, "Active", None)]


def test_a_tenant_logo_stored_on_the_default_row_is_never_sent_or_carried(api, world, templates, db):
    db.get(m.CertificateTemplate, STANDARD).tenant_logo = "b" * 32 + ".png"  # a hand-edited row
    db.commit()
    client = api(world.admin_id)
    listed = next(t for t in client.get("/lms/certificate-templates").json() if t["certificateId"] == str(CID[STANDARD]))
    assert listed["tenantLogo"] is None
    assert put(client, STANDARD, layout="elegant").json()["tenantLogo"] is None
    assert versions(db, STANDARD)[-1].tenant_logo is None


def add_template(db, name: str):
    """One more of Acme's templates (id 5), beside the ones the `templates` fixture makes."""
    CID[5] = uuid.UUID(int=5)
    db.add(m.CertificateTemplate(id=5, certificate_id=CID[5], name=name, colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=1, is_tenant_creation=True))
    db.commit()


def test_a_failed_update_changes_nothing(api, world, templates, db):
    add_template(db, "Silver")
    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    assert put(api(world.admin_id), GOLD, name="Silver", layout="elegant").status_code == 409  # another active Kanvas template's name
    rows = versions(db, GOLD)
    assert [(t.id, t.is_active, t.layout) for t in rows] == [(GOLD, True, "modern")]
    assert db.get(m.Course, world.live).certificate_id == CID[GOLD]


def test_a_failure_in_the_middle_rolls_the_whole_update_back(db, world, templates, monkeypatch):
    from app.services import certificate_template_ref as ref

    def boom(*_a, **_k):
        raise RuntimeError("the insert failed")

    old = db.get(m.CertificateTemplate, GOLD)
    monkeypatch.setattr(db, "flush", boom)
    with pytest.raises(RuntimeError):
        ref.new_version(db, old, {"layout": "elegant"})
    db.rollback()
    monkeypatch.undo()
    assert [(t.id, t.is_active) for t in versions(db, GOLD)] == [(GOLD, True)]


def test_a_status_switch_alone_changes_the_row_in_place(api, world, templates, db):
    r = put(api(world.admin_id), GOLD, status="Inactive", reason="Old design")
    assert r.status_code == 200 and (r.json()["id"], r.json()["version"], r.json()["status"]) == (GOLD, 1, "Inactive")
    rows = versions(db, GOLD)
    assert [(t.id, t.is_active, t.status) for t in rows] == [(GOLD, True, "Inactive")]


def test_the_name_may_stay_but_not_take_another_active_templates(api, world, templates, db):
    add_template(db, "Silver")
    client = api(world.admin_id)
    assert put(client, GOLD, name="Gold", layout="elegant").status_code == 200  # the old version's name, kept
    assert put(client, GOLD, name="Gold", layout="sidebar").status_code == 200  # and again: earlier versions never clash
    assert put(client, GOLD, name="silver").status_code == 409
    assert put(client, GOLD, name="Gold Standard").json()["name"] == "Gold Standard"
    assert [t.name for t in versions(db, GOLD)] == ["Gold", "Gold", "Gold", "Gold Standard"]


def test_the_certificate_id_is_a_uuid_in_the_path(api, world, templates):
    client = api(world.admin_id)
    assert client.put(f"/lms/certificate-templates/{uuid.UUID(int=99)}", json={"layout": "elegant"}).status_code == 404
    assert client.put("/lms/certificate-templates/1", json={"layout": "elegant"}).status_code == 422  # a primary key is not accepted
    assert client.put("/lms/certificate-templates/not-a-uuid", json={"layout": "elegant"}).status_code == 422
    assert client.patch(f"/lms/certificate-templates/{CID[GOLD]}", json={"layout": "elegant"}).status_code == 405  # PATCH is gone


def test_an_edit_switches_off_every_other_version_even_a_stray_active_one(api, world, templates, db):
    db.add(m.CertificateTemplate(  # a hand-made second active row of the same certificate
        id=9, certificate_id=CID[GOLD], version=2, name="Gold", colors=COLORS, status="Active", signatures=[], signature_details=[],
    ))
    db.commit()
    r = put(api(world.admin_id), GOLD, layout="elegant")
    assert r.status_code == 200
    assert [(t.version, t.is_active) for t in versions(db, GOLD)] == [(1, False), (2, False), (3, True)]


# ------------------------------------------------------------------ courses
def test_a_course_follows_the_new_version_without_being_touched(api, world, templates, db):
    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    new_id = put(api(world.admin_id), GOLD, layout="elegant").json()["id"]
    db.expire_all()
    course = db.get(m.Course, world.live)
    assert course.certificate_id == CID[GOLD]
    assert course.template.id == new_id and course.template.layout == "elegant"


def test_every_course_of_the_certificate_follows(api, world, templates, db):
    for course in (world.live, world.tenant_made):
        db.get(m.Course, course).certificate_id = CID[GOLD]
    db.commit()
    put(api(world.admin_id), GOLD, layout="elegant")
    db.expire_all()
    assert {db.get(m.Course, c).template.layout for c in (world.live, world.tenant_made)} == {"elegant"}


# ------------------------------------------------------------------ certificates already issued / issued later
def test_an_issued_certificate_keeps_its_version_and_a_later_one_gets_the_new(api, world, templates, db, plain_insert):
    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    first, _ = issued(db, world)
    before = cert_service.detail_out(db, first)
    snapshot = (first.id, first.number, first.certificate_templates_id, first.learner_name, first.course_name)
    db.commit()

    new_id = put(api(world.admin_id), GOLD, layout="elegant", titleText="Updated").json()["id"]

    db.expire_all()
    first = db.get(lm.LmsCertificate, first.id)
    assert (first.id, first.number, first.certificate_templates_id, first.learner_name, first.course_name) == snapshot
    assert first.certificate_templates_id == GOLD  # the primary key of the version it was issued under
    assert cert_service.detail_out(db, first) == before  # and it is still drawn from that version

    second, _ = cert_service.issue_certificate(db, db.get(lm.Enrollment, world.enr_a), db.get(lm.LmsUser, world.learner_a), db.get(m.Course, world.live), 80.0)
    assert second.certificate_templates_id == new_id
    assert cert_service.detail_out(db, second).title_text == "Updated"


def test_a_sample_certificate_is_drawn_from_the_new_version(api, learner, world, templates, db):
    from app.services import courses

    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    ctx = learner(world.learner_a)
    assert courses.content_certificate_sample(ctx, world.live).layout == "modern"
    put(api(world.admin_id), GOLD, layout="elegant")
    db.expire_all()
    assert courses.content_certificate_sample(ctx, world.live).layout == "elegant"


# ------------------------------------------------------------------ the tenant's Admin Panel
def test_a_tenant_update_is_a_new_version_of_its_own_template(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[ACME_AWARD]
    db.commit()
    out = tenant_service.update(learner(world.learner_a), None, CID[ACME_AWARD], CertificateTemplateUpdate(layout="sidebar", title_text="Well done"))
    assert (out.certificate_id, out.version, out.layout, out.title_text, out.used_by) == (CID[ACME_AWARD], 2, "sidebar", "Well done", ["Course C011"])
    old, new = versions(db, ACME_AWARD)
    assert (old.is_active, new.is_active, new.id, new.tenant_id, new.is_tenant_creation) == (False, True, out.id, world.acme, True)
    assert db.get(m.Course, world.tenant_made).template.id == out.id


def test_a_tenant_cannot_update_others_templates(learner, world, templates, db):
    ctx = learner(world.learner_a)
    for template in (BETA_BADGE,):  # another tenant's
        with pytest.raises(HTTPException) as e:
            tenant_service.update(ctx, None, CID[template], CertificateTemplateUpdate(layout="sidebar"))
        assert e.value.status_code == 404
    assert len(versions(db, BETA_BADGE)) == 1


def test_a_tenant_status_switch_is_in_place_and_a_template_in_use_cannot_be_deactivated(learner, world, templates, db):
    ctx = learner(world.learner_a)
    db.get(m.Course, world.tenant_made).certificate_id = CID[ACME_AWARD]
    db.commit()
    with pytest.raises(HTTPException) as e:
        tenant_service.update(ctx, None, CID[ACME_AWARD], CertificateTemplateUpdate(status="Inactive", reason="Rebranding"))
    assert e.value.status_code == 409
    db.get(m.Course, world.tenant_made).certificate_id = None
    db.commit()
    out = tenant_service.update(ctx, None, CID[ACME_AWARD], CertificateTemplateUpdate(status="Inactive", reason="Rebranding"))
    assert (out.id, out.version, out.status) == (ACME_AWARD, 1, "Inactive")
    assert len(versions(db, ACME_AWARD)) == 1


# ------------------------------------------------------------------ new templates
def test_a_new_template_is_a_new_certificate_at_version_one(api, world, templates, db):
    client = api(world.admin_id)
    a = client.post("/lms/certificate-templates", json={"name": "Silver", "colors": COLORS}).json()
    b = client.post("/lms/certificate-templates", json={"name": "Bronze", "colors": COLORS}).json()
    assert (a["version"], b["version"]) == (1, 1)
    uuid.UUID(a["certificateId"])  # a uuid
    assert a["certificateId"] != b["certificateId"]
    assert client.post("/lms/certificate-templates", json={"name": "silver", "colors": COLORS}).status_code == 409


def test_a_replaced_templates_name_can_be_used_by_a_new_template(api, world, templates):
    client = api(world.admin_id)
    put(client, GOLD, name="Gold Standard")  # Gold (version 1) is switched off
    assert client.post("/lms/certificate-templates", json={"name": "Gold", "colors": COLORS}).status_code == 201


def test_the_list_marks_the_default_and_has_no_edit_flag(api, world, templates, db):
    rows = {t["name"]: t for t in api(world.admin_id).get("/lms/certificate-templates").json()}
    assert rows["Standard"]["isDefault"] is True and rows["Gold"]["isDefault"] is False
    assert all("isEditable" not in t for t in rows.values())


def test_an_issued_certificate_number_reads_the_tenant_code_then_the_generated_part(db, world, templates, plain_insert):
    import re

    use_certificate(db, world.live, CID[GOLD])
    db.commit()
    cert, _ = issued(db, world)
    code = db.get(m.Tenant, cert.tenant_id).code.upper()
    assert re.fullmatch(rf"{code}-{cert.tenant_id:04d}-\d{{6}}-{cert.id:06d}", cert.number), cert.number
