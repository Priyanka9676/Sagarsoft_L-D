"""Tenant LMS: a course the tenant created picks one of the active certificate templates the tenant made in its LMS. Kanvas's
own templates are not offered, the default included (a course that picks none is given the default, on the server). A course stores its template by certificate_id (shared by every version of
the template); an older client may still send the name, which is not used."""
from __future__ import annotations

import uuid

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.services import authoring as service
from app.schemas.courses import CourseIn, CourseUpdate

DEFAULT = "Default (no template)"


@pytest.fixture()
def templates(db, world):
    """Acme's own: Gold, Azure (active), Retired (inactive); Kanvas's: Kanvas Classic and the default."""
    colors = ["#5c2d91", "#f5b800", "#ffffff"]
    own = {"tenant_id": world.acme, "is_tenant_creation": True}
    db.add_all([
        m.CertificateTemplate(name="Gold", colors=colors, status="Active", signatures=["HR"], signature_details=[], **own),
        m.CertificateTemplate(name="Azure", colors=colors, status="Active", signatures=["HR"], signature_details=[], **own),
        m.CertificateTemplate(name="Retired", colors=colors, status="Inactive", signatures=["HR"], signature_details=[], **own),
        m.CertificateTemplate(name="Kanvas Classic", colors=colors, status="Active", signatures=["HR"], signature_details=[]),
        m.CertificateTemplate(name=DEFAULT, colors=colors, status="Active", signatures=["HR"], signature_details=[], is_default=True),
    ])
    db.commit()


def cid(db, name: str) -> uuid.UUID:
    return db.scalars(select(m.CertificateTemplate.certificate_id).where(m.CertificateTemplate.name == name)).one()


def tid(db, name: str) -> int:
    return db.scalars(select(m.CertificateTemplate.id).where(m.CertificateTemplate.name == name)).one()


def new_course(**extra) -> CourseIn:
    return CourseIn(name="Fire Safety", category="Organization-wide", **extra)


def test_the_course_form_lists_only_the_tenants_active_templates(learner, world, templates):
    ctx = learner(world.learner_a)
    # this tenant's own active templates: not Kanvas's (the default too) or another tenant's
    assert service.options(ctx)["certificate_template_options"] == [
        {"id": tid(ctx.db, "Azure"), "certificate_id": cid(ctx.db, "Azure"), "name": "Azure", "is_default": False},
        {"id": tid(ctx.db, "Gold"), "certificate_id": cid(ctx.db, "Gold"), "name": "Gold", "is_default": False},
    ]


def test_the_tenants_certificate_page_lists_its_own_and_the_default(learner, world, templates):
    from app.services import certificate_templates as page

    rows = {r.name: r.owner for r in page.list_for(learner(world.learner_a))}
    assert rows == {"Azure": "tenant", "Default (no template)": "kanvas", "Gold": "tenant", "Retired": "tenant"}


def test_a_new_course_keeps_the_template_it_picked(learner, world, templates):
    ctx = learner(world.learner_a)
    course = service.create_course(ctx, None, new_course(certificate_id=cid(ctx.db, "Gold")))
    assert course.certificate_id == cid(ctx.db, "Gold")
    assert course.template.name == "Gold"


def test_a_template_name_in_the_request_is_not_used(learner, world, templates):
    ctx = learner(world.learner_a)
    course = service.create_course(ctx, None, CourseIn.model_validate({"name": "Fire Safety", "category": "Organization-wide", "certificateTemplate": "Gold"}))
    assert course.certificate_id == cid(ctx.db, DEFAULT)


def test_a_new_course_without_a_template_gets_the_default(learner, world, templates):
    ctx = learner(world.learner_a)
    assert service.create_course(ctx, None, new_course()).certificate_id == cid(ctx.db, DEFAULT)


@pytest.mark.parametrize("name", ["Retired", "Kanvas Classic", DEFAULT])
def test_an_inactive_kanvas_or_default_template_picked_by_certificate_id_is_refused(learner, world, templates, name):
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.create_course(ctx, None, new_course(certificate_id=cid(ctx.db, name)))
    assert e.value.status_code == 422


def test_an_unknown_certificate_id_is_refused(learner, world, templates):
    with pytest.raises(HTTPException) as e:
        service.create_course(learner(world.learner_a), None, new_course(certificate_id=uuid.uuid4()))
    assert e.value.status_code == 422


def test_another_tenants_template_is_refused(learner, world, db, templates):
    other = m.CertificateTemplate(
        name="Beta Only", colors=["#5c2d91", "#f5b800", "#ffffff"], status="Active", signatures=["HR"], signature_details=[],
        tenant_id=world.beta, is_tenant_creation=True,
    )
    db.add(other)
    db.commit()
    with pytest.raises(HTTPException) as e:
        service.create_course(learner(world.learner_a), None, new_course(certificate_id=other.certificate_id))
    assert e.value.status_code == 422


def test_an_edit_changes_the_template_but_cannot_pick_the_default(learner, world, templates):
    ctx = learner(world.learner_a)  # acme created `tenant_made`
    azure, gold = cid(ctx.db, "Azure"), cid(ctx.db, "Gold")
    assert service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=azure)).certificate_id == azure
    assert service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=gold)).certificate_id == gold
    with pytest.raises(HTTPException) as e:
        service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=cid(ctx.db, DEFAULT)))
    assert e.value.status_code == 422


def test_an_edit_that_names_no_template_leaves_it_as_it_is(learner, world, templates):
    ctx = learner(world.learner_a)
    azure = cid(ctx.db, "Azure")
    service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=azure))
    assert service.update_course(ctx, None, world.tenant_made, CourseUpdate(name="Renamed")).certificate_id == azure


def test_an_edit_may_keep_a_template_deactivated_since_but_not_pick_one(learner, world, templates):
    ctx = learner(world.learner_a)
    retired, default = cid(ctx.db, "Retired"), cid(ctx.db, DEFAULT)
    ctx.db.get(m.Course, world.tenant_made).certificate_id = retired
    ctx.db.commit()
    kept = service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=retired, name="Renamed"))
    assert kept.certificate_id == retired
    ctx.db.get(m.Course, world.tenant_made).certificate_id = default
    ctx.db.commit()
    with pytest.raises(HTTPException) as e:
        service.update_course(ctx, None, world.tenant_made, CourseUpdate(certificate_id=retired))
    assert e.value.status_code == 422
