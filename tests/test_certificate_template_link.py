"""A course points at its certificate template by certificate_id (shared by every version of the template) and an issued
certificate by the id of the version it was issued under (certificate_templates_id), so the template's name can change
without touching either."""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app import models as m
from tests.conftest import use_certificate
from app import models as lm
from app.repositories import certificates as cert_repo
from app.services import certificates as service

COLORS = ["#5c2d91", "#f5b800", "#ffffff"]
DEFAULT = "Default (no template)"


@pytest.fixture()
def templates(db):
    db.add_all([
        m.CertificateTemplate(name=DEFAULT, colors=COLORS, status="Active", signatures=["HR"], signature_details=[], layout="classic", is_default=True),
        m.CertificateTemplate(name="Gold", colors=COLORS, status="Active", signatures=["HR"], signature_details=[], layout="modern"),
        m.CertificateTemplate(name="Retired", colors=COLORS, status="Inactive", signatures=["HR"], signature_details=[]),
    ])
    db.commit()
    return {t.name: SimpleNamespace(id=t.id, cid=t.certificate_id) for t in db.scalars(select(m.CertificateTemplate))}


def test_a_course_resolves_to_the_active_version_of_its_certificate(db, world, templates):
    course = db.get(m.Course, world.spare)
    course.certificate_id = templates["Gold"].cid
    db.commit()
    db.expire_all()
    assert db.get(m.Course, world.spare).template.id == templates["Gold"].id


# ------------------------------------------------------------------ issued certificates (tenant LMS)
@pytest.fixture()
def plain_insert(monkeypatch):
    """The suite runs on SQLite, which has no INSERT ... ON CONFLICT of the Postgres kind: a plain INSERT with the same values."""
    def insert(db, values):
        return db.execute(lm.LmsCertificate.__table__.insert().values(**values)).inserted_primary_key[0]

    monkeypatch.setattr(cert_repo, "insert_if_absent", insert)


def issue(db, world):
    enrollment = db.get(lm.Enrollment, world.enr_b)
    return service.issue_certificate(db, enrollment, db.get(lm.LmsUser, world.learner_b), db.get(m.Course, world.live), 90.0)


def test_an_issued_certificate_stores_the_id_of_the_courses_active_template(db, world, templates, plain_insert):
    use_certificate(db, world.live, templates["Gold"].cid)
    db.commit()
    cert, new = issue(db, world)
    assert new and cert.certificate_templates_id == templates["Gold"].id


def test_an_issued_certificate_is_drawn_from_its_template_even_after_a_rename(db, world, templates, plain_insert):
    use_certificate(db, world.live, templates["Gold"].cid)
    db.commit()
    cert, _ = issue(db, world)
    assert service.detail_out(db, cert).layout == "modern"
    db.get(m.CertificateTemplate, templates["Gold"].id).name = "Gold Standard"
    db.commit()
    assert service.detail_out(db, cert).layout == "modern"
    assert cert.certificate_templates_id == templates["Gold"].id  # nothing on the certificate follows the name


def test_a_certificate_without_a_template_is_drawn_from_the_default_one(db, world, templates):
    db.get(m.CertificateTemplate, templates[DEFAULT].id).layout = "sidebar"
    db.commit()
    assert service.design_for(db, None).layout == "sidebar"
    assert service.design_for(db, 999_999).layout == "sidebar"  # a template that no longer exists


def test_with_no_default_row_the_built_in_design_is_drawn(db):
    assert service.design_for(db, None) == service.CertificateDesign()


def test_the_default_is_the_marked_row_only_never_found_by_name(api, world, templates, db):
    from app.services import certificate_template_ref as ref
    assert ref.default_template_id(db) == templates[DEFAULT].id
    assert ref.default_certificate_id(db) == templates[DEFAULT].cid
    # move the mark to Gold: the row still named "Default (no template)" is no longer the default
    db.get(m.CertificateTemplate, templates[DEFAULT].id).is_default = False
    db.commit()
    assert ref.default_template_id(db) is None
    assert ref.default_certificate_id(db) is None
    db.get(m.CertificateTemplate, templates["Gold"].id).is_default = True
    db.commit()
    assert ref.default_template_id(db) == templates["Gold"].id


# ------------------------------------------------------------------ certificate number prefix
def test_a_certificate_number_starts_with_the_tenants_code(db, world):
    assert service.number_prefix(db, world.acme) == "ACME"  # upper case


def test_a_long_tenant_code_is_never_cut_and_the_longest_number_fits_the_column(db, world):
    code = "A" * 40  # the longest a tenant code can be (tenants.code is varchar(40))
    db.get(m.Tenant, world.acme).code = code.lower()
    db.commit()
    prefix = service.number_prefix(db, world.acme)
    assert prefix == code
    assert len(f"{prefix}-{2_147_483_647}-202611-{2_147_483_647}") <= 80  # the widest tenant id and certificate id
