"""Admin Panel > Certificate: the admin makes and edits certificate templates; a course picks one of the active ones."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException

from app import models as m
from app.services import authoring
from app.services import certificate_templates as service
from app.schemas.certificates import CertificateTemplateIn, CertificateTemplateUpdate
from app.schemas.courses import CourseUpdate

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
CID = {i: uuid.UUID(int=i) for i in range(1, 4)}  # each template's certificate_id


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
    """Gold and Award (active), Retired (inactive)."""
    db.add_all([
        m.CertificateTemplate(id=1, certificate_id=CID[1], name="Gold", colors=COLORS, status="Active", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=2, certificate_id=CID[2], name="Retired", colors=COLORS, status="Inactive", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=3, certificate_id=CID[3], name="Award", colors=COLORS, status="Active", signatures=[], signature_details=[]),
    ])
    db.commit()


def body(name: str, **kw) -> CertificateTemplateIn:
    return CertificateTemplateIn(name=name, colors=COLORS, **kw)


def test_the_list_has_every_template_whatever_its_status(learner, world, templates):
    assert {r.name: r.status for r in service.list_for(learner(world.learner_a))} == {"Gold": "Active", "Retired": "Inactive", "Award": "Active"}


def test_the_used_by_courses_of_a_listed_template_are_shown(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[3]
    db.commit()
    rows = {r.name: r for r in service.list_for(learner(world.learner_a))}
    assert rows["Award"].used_by == ["Course C011"]


def test_an_admin_creates_a_template(learner, world, templates, db):
    made = service.create(learner(world.learner_a), None, body("  Safety Star ", layout="elegant"))
    assert (made.name, made.layout, made.status, made.version) == ("Safety Star", "elegant", "Active", 1)
    saved = db.get(m.CertificateTemplate, made.id)
    assert (saved.is_current, saved.is_active, saved.is_default) == (True, True, False)


@pytest.mark.parametrize("name", ["Award", "award", "AWARD", "Retired"])
def test_a_name_in_use_is_refused_in_any_case(learner, world, templates, name):
    with pytest.raises(HTTPException) as e:
        service.create(learner(world.learner_a), None, body(name))
    assert e.value.status_code == 409


def test_the_name_of_a_replaced_version_is_free(learner, world, templates, db):
    db.get(m.CertificateTemplate, 3).is_current = False
    db.commit()
    assert service.create(learner(world.learner_a), None, body("Award")).name == "Award"


def test_the_name_kept_for_courses_without_a_template_is_refused(learner, world, templates):
    with pytest.raises(HTTPException) as e:
        service.create(learner(world.learner_a), None, body("Default (no template)"))
    assert e.value.status_code == 422


def test_an_admin_edits_a_template(learner, world, templates):
    out = service.update(learner(world.learner_a), None, CID[3], CertificateTemplateUpdate(layout="sidebar", title_text="Well done"))
    assert (out.layout, out.title_text, out.name) == ("sidebar", "Well done", "Award")


def test_deactivating_asks_why(learner, world, templates):
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive"))
    assert e.value.status_code == 422
    assert service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive", reason="Rebranding")).status == "Inactive"


def test_the_course_form_offers_the_active_templates(learner, world, templates):
    names = [o["name"] for o in authoring.options(learner(world.learner_a))["certificate_template_options"]]
    assert names == ["Award", "Gold"]


def test_a_course_may_pick_an_active_template_but_not_an_inactive_one(learner, world, templates):
    ctx = learner(world.learner_a)
    assert authoring.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=CID[3])).certificate_id == CID[3]
    with pytest.raises(HTTPException) as e:
        authoring.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=CID[2]))
    assert e.value.status_code == 422


def test_the_course_form_may_read_the_template_list_but_not_change_a_template(learner, world, templates):
    from app.routers import certificate_templates as routes

    ctx = learner(world.learner_a)
    ctx._privileges = {"content.view"}  # a course author without settings.manage
    assert routes.read(ctx) is ctx
    with pytest.raises(HTTPException) as e:
        routes.manage(ctx)
    assert e.value.status_code == 403
    ctx._privileges = set()
    with pytest.raises(HTTPException):
        routes.read(ctx)


def test_a_template_its_courses_use_cannot_be_deactivated(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[3]
    db.commit()
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive", reason="Rebranding"))
    assert e.value.status_code == 409
    assert "1 course" in e.value.detail
    # other changes still save, and once no course names it, it can be deactivated
    assert service.update(ctx, None, CID[3], CertificateTemplateUpdate(layout="modern")).layout == "modern"
    db.get(m.Course, world.tenant_made).certificate_id = None
    db.commit()
    assert service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive", reason="Rebranding")).status == "Inactive"
