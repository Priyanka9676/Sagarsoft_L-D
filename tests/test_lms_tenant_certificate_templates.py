"""Tenant LMS: Admin Panel > Certificate - a tenant makes and edits its own certificate templates beside the Kanvas ones.
Only that tenant (of all tenants) sees, changes and picks its templates; the Kanvas Certificates page lists and edits them too."""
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
CID = {i: uuid.UUID(int=i) for i in range(1, 5)}  # each template's certificate_id


@pytest.fixture()
def templates(db, world):
    """Kanvas: Gold (active), Retired (inactive); Acme's own: Acme Award; Beta's own: Beta Badge."""
    db.add_all([
        m.CertificateTemplate(id=1, certificate_id=CID[1], name="Gold", colors=COLORS, status="Active", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=2, certificate_id=CID[2], name="Retired", colors=COLORS, status="Inactive", signatures=[], signature_details=[]),
        m.CertificateTemplate(id=3, certificate_id=CID[3], name="Acme Award", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.acme, is_tenant_creation=True),
        m.CertificateTemplate(id=4, certificate_id=CID[4], name="Beta Badge", colors=COLORS, status="Active", signatures=[], signature_details=[], tenant_id=world.beta, is_tenant_creation=True),
    ])
    db.commit()


def body(name: str, **kw) -> CertificateTemplateIn:
    return CertificateTemplateIn(name=name, colors=COLORS, **kw)


def names(rows) -> dict[str, str]:
    return {r.name: r.owner for r in rows}


def test_a_tenant_lists_only_the_templates_it_created(learner, world, templates):
    assert names(service.list_for(learner(world.learner_a))) == {"Acme Award": "tenant"}
    assert names(service.list_for(learner(world.learner_c))) == {"Beta Badge": "tenant"}


def test_a_template_of_the_tenant_not_flagged_as_a_tenant_creation_is_not_listed(learner, world, templates, db):
    db.get(m.CertificateTemplate, 3).is_tenant_creation = False
    db.commit()
    assert names(service.list_for(learner(world.learner_a))) == {}


def test_the_used_by_courses_of_a_listed_template_are_shown(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[3]
    db.commit()
    rows = {r.name: r for r in service.list_for(learner(world.learner_a))}
    assert rows["Acme Award"].used_by == ["Course C011"]


def test_a_tenant_creates_its_own_template(learner, world, templates, db):
    made = service.create(learner(world.learner_a), None, body("  Safety Star ", layout="elegant"))
    assert (made.name, made.owner, made.layout) == ("Safety Star", "tenant", "elegant")
    saved = db.get(m.CertificateTemplate, made.id)
    assert (saved.tenant_id, saved.is_tenant_creation) == (world.acme, True)
    assert "Safety Star" not in names(service.list_for(learner(world.learner_c)))  # beta never sees it


@pytest.mark.parametrize("name", ["Acme Award", "acme award", "ACME AWARD"])
def test_a_name_the_tenant_already_has_is_refused_in_any_case(learner, world, templates, name):
    with pytest.raises(HTTPException) as e:
        service.create(learner(world.learner_a), None, body(name))
    assert e.value.status_code == 409


@pytest.mark.parametrize("name", ["Gold", "gold", "BETA BADGE"])  # Kanvas's and another tenant's names are not this tenant's
def test_a_tenant_may_take_a_name_only_others_have(learner, world, templates, name):
    assert service.create(learner(world.learner_a), None, body(name)).name == name


def test_a_tenant_may_take_the_name_of_its_own_inactive_template(learner, world, templates, db):
    db.get(m.CertificateTemplate, 3).is_active = False
    db.commit()
    assert service.create(learner(world.learner_a), None, body("Acme Award")).name == "Acme Award"


def test_the_name_kept_for_courses_without_a_template_is_refused(learner, world, templates):
    with pytest.raises(HTTPException) as e:
        service.create(learner(world.learner_a), None, body("Default (no template)"))
    assert e.value.status_code == 422


def test_a_tenant_edits_its_own_template(learner, world, templates):
    out = service.update(learner(world.learner_a), None, CID[3], CertificateTemplateUpdate(layout="sidebar", title_text="Well done"))
    assert (out.layout, out.title_text, out.name) == ("sidebar", "Well done", "Acme Award")


@pytest.mark.parametrize("template_id", [1, 4])  # Kanvas's Gold, Beta's own
def test_a_kanvas_template_or_another_tenants_cannot_be_edited(learner, world, templates, template_id):
    with pytest.raises(HTTPException) as e:
        service.update(learner(world.learner_a), None, CID[template_id], CertificateTemplateUpdate(layout="sidebar"))
    assert e.value.status_code == 404


def test_deactivating_asks_why(learner, world, templates):
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive"))
    assert e.value.status_code == 422
    assert service.update(ctx, None, CID[3], CertificateTemplateUpdate(status="Inactive", reason="Rebranding")).status == "Inactive"


def test_the_course_form_offers_only_the_tenants_own_templates(learner, world, templates):
    names = lambda ctx: [o["name"] for o in authoring.options(ctx)["certificate_template_options"]]  # noqa: E731
    assert names(learner(world.learner_a)) == ["Acme Award"]
    assert names(learner(world.learner_c)) == ["Beta Badge"]


@pytest.mark.parametrize("template_id", [4, 1])  # another tenant's (Beta Badge), a Kanvas one (Gold)
def test_a_course_may_pick_the_tenants_own_template_only(learner, world, templates, template_id):
    ctx = learner(world.learner_a)
    assert authoring.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=CID[3])).certificate_id == CID[3]
    with pytest.raises(HTTPException) as e:
        authoring.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=CID[template_id]))
    assert e.value.status_code == 422


def test_a_course_keeps_a_kanvas_template_it_already_has(learner, world, templates, db):
    db.get(m.Course, world.tenant_made).certificate_id = CID[1]  # Kanvas's Gold
    db.commit()
    ctx = learner(world.learner_a)
    assert authoring.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=CID[1])).certificate_id == CID[1]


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
