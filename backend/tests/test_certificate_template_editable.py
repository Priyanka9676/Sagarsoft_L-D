"""Only the active version of a template can be edited (a replaced one is not found), and there is no per-template edit flag;
a template that is not active (is_current false) is left out of the lists but whatever already points at it keeps working."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.services import authoring
from app.services import certificate_templates as tenant_service
from app.schemas.certificates import CertificateTemplateUpdate

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
KANVAS_ONE, KANVAS_TWO, ACME_ONE, ACME_TWO = 1, 2, 3, 4
CID = {i: uuid.UUID(int=i) for i in range(1, 5)}  # each template's certificate_id


@pytest.fixture()
def learner(learner):
    """The courses here are made and edited by someone who may approve them, so they are published at once."""
    def make(user_id: int):
        ctx = learner(user_id)
        ctx._privileges = {"course.approve"}
        return ctx

    return make


@pytest.fixture()
def templates(db, world):
    """Four templates, all active."""
    db.add_all([
        m.CertificateTemplate(id=KANVAS_ONE, certificate_id=CID[KANVAS_ONE], name="Kanvas One", colors=COLORS, status="Active", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=KANVAS_TWO, certificate_id=CID[KANVAS_TWO], name="Kanvas Two", colors=COLORS, status="Active", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=ACME_ONE, certificate_id=CID[ACME_ONE], name="Acme One", colors=COLORS, status="Active", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=ACME_TWO, certificate_id=CID[ACME_TWO], name="Acme Two", colors=COLORS, status="Active", signatures=[], signature_details=[]),
    ])
    db.commit()


# ------------------------------------------------------------------ editing
def test_the_lists_no_longer_carry_an_edit_flag(api, learner, world, templates):
    rows = api(world.admin_id).get("/lms/certificate-templates").json()
    assert {t["name"] for t in rows} == {"Acme One", "Acme Two", "Kanvas One", "Kanvas Two"}
    assert all("isEditable" not in t for t in rows)
    assert all(not hasattr(r, "is_editable") for r in tenant_service.list_for(learner(world.learner_a)))


@pytest.mark.parametrize("change", [{"layout": "sidebar"}, {"name": "Renamed"}, {"titleText": "New"}])
@pytest.mark.parametrize("template_id", [KANVAS_ONE, ACME_ONE])
def test_every_active_template_can_be_changed_from_the_kanvas_page(api, world, templates, db, template_id, change):
    assert api(world.admin_id).put(f"/lms/certificate-templates/{CID[template_id]}", json=change).status_code == 200


def test_a_tenant_can_change_its_own_template(learner, world, templates):
    out = tenant_service.update(learner(world.learner_a), None, CID[ACME_ONE], CertificateTemplateUpdate(layout="sidebar"))
    assert out.layout == "sidebar"


def test_a_template_that_is_not_active_is_not_found_when_edited(api, learner, world, templates, db):
    for template_id in (KANVAS_ONE, ACME_ONE):
        db.get(m.CertificateTemplate, template_id).is_current = False
    db.commit()
    assert api(world.admin_id).put(f"/lms/certificate-templates/{CID[KANVAS_ONE]}", json={"layout": "sidebar"}).status_code == 404
    with pytest.raises(HTTPException) as e:
        tenant_service.update(learner(world.learner_a), None, CID[ACME_ONE], CertificateTemplateUpdate(layout="sidebar"))
    assert e.value.status_code == 404


def test_an_edit_leaves_only_the_new_version_active(api, world, templates, db):
    client = api(world.admin_id)
    for layout in ("elegant", "sidebar"):
        assert client.put(f"/lms/certificate-templates/{CID[KANVAS_TWO]}", json={"layout": layout}).status_code == 200
    db.expire_all()
    rows = db.scalars(
        select(m.CertificateTemplate).where(m.CertificateTemplate.certificate_id == CID[KANVAS_TWO]).order_by(m.CertificateTemplate.version)
    ).all()
    assert [(t.version, t.is_current) for t in rows] == [(1, False), (2, False), (3, True)]


def test_a_view_only_flag_sent_in_the_body_is_ignored(api, world, templates, db):
    r = api(world.admin_id).put(f"/lms/certificate-templates/{CID[KANVAS_TWO]}", json={"isEditable": False, "layout": "elegant"})
    assert r.status_code == 200 and "isEditable" not in r.json()
    # still editable afterwards
    assert api(world.admin_id).put(f"/lms/certificate-templates/{CID[KANVAS_TWO]}", json={"layout": "sidebar"}).status_code == 200


def test_a_template_can_still_be_picked_for_a_course(learner, world, templates, db):
    ctx = learner(world.learner_a)
    course = authoring.update_course(ctx, None, world.tenant_made, authoring.CourseUpdate(certificate_id=CID[ACME_ONE]))
    assert course.certificate_id == CID[ACME_ONE]


# ------------------------------------------------------------------ is_current (a replaced version)
def test_a_template_that_is_not_active_is_left_out_of_the_lists(api, learner, world, templates, db):
    for template_id in (KANVAS_TWO, ACME_TWO):
        db.get(m.CertificateTemplate, template_id).is_current = False
    db.commit()
    assert "Kanvas Two" not in [t["name"] for t in api(world.admin_id).get("/lms/certificate-templates").json()]
    ctx = learner(world.learner_a)
    assert "Acme Two" not in [r.name for r in tenant_service.list_for(ctx)]
    assert "Acme Two" not in [o["name"] for o in authoring.options(ctx)["certificate_template_options"]]
