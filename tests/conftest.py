"""Test harness: the whole schema in one in-memory SQLite database, so tests never touch a shared Postgres.

Every schema the models use (KANVAS_DB_SCHEMA and KANVAS_LMS_SCHEMA) is an ATTACHed in-memory database on one shared
connection (StaticPool). The few Postgres-only column types are rendered as their nearest SQLite type. Tests seed
their own rows and talk to the real routers (FastAPI TestClient, auth dependency overridden) or to the LMS services
directly with an AuthContext - the same code paths a request takes.
"""
from __future__ import annotations

import uuid
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine, event
from sqlalchemy.dialects import postgresql as pg
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

for _type, _sql in ((pg.JSONB, "JSON"), (pg.INET, "VARCHAR(45)"), (pg.ARRAY, "JSON"), (pg.BYTEA, "BLOB"), (pg.TSVECTOR, "TEXT")):
    compiles(_type, "sqlite")(lambda el, cmp, _sql=_sql, **kw: _sql)
# SQLite only auto-numbers an "INTEGER PRIMARY KEY"; the LMS tables use BIGINT ids.
compiles(BigInteger, "sqlite")(lambda el, cmp, **kw: "INTEGER")

from app.core.config import get_settings  # noqa: E402
from app.core.database import Base, get_read_db  # noqa: E402
from app import models as m  # noqa: E402
from app import models as lm  # noqa: E402
from app.core.enums import EnrollmentStatus  # noqa: E402
from app.core.security import AuthContext  # noqa: E402

PACKAGE_ID = str(uuid.UUID("11111111-1111-4111-8111-111111111111"))

@pytest.fixture(autouse=True)
def certificate_templates_dir(tmp_path, monkeypatch):
    """Certificate template pictures (services/certificate_images.py) go to this test's own folder, never the project's.
    Nothing is created until a picture is stored."""
    folder = tmp_path / "certificate-templates"
    monkeypatch.setattr(get_settings(), "certificate_templates_dir", str(folder))
    return folder


@pytest.fixture()
def engine():
    st = get_settings()
    eng = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(eng, "connect")
    def _attach(conn, _):
        for schema in {st.db_schema, st.lms_schema}:
            conn.execute(f"ATTACH DATABASE ':memory:' AS \"{schema}\"")

    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture()
def Session(engine):
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


@pytest.fixture()
def db(Session):
    s = Session()
    yield s
    s.close()


class World:
    """Ids of the seeded rows."""

    admin_id = 1000  # the Acme user the `api` client is signed in as (learner_a)
    acme, beta, gamma = 1, 2, 3  # gamma has no courses
    live = 10  # approved, Active, assigned to acme (assigned) + beta (purchased), with a module and a SCORM package
    tenant_made = 11  # created by acme in its LMS (source "created")
    spare = 12  # approved, Active, assigned to nobody
    retired = 13  # approved, Inactive, assigned to nobody
    pending = 14  # Active but still awaiting approval
    module = 100
    learner_a, learner_b, learner_c = 1000, 1001, 1002  # a, b in acme; c in beta
    enr_a, enr_b, enr_c, enr_gone = 5000, 5001, 5002, 5003


@pytest.fixture()
def world(db) -> type[World]:
    w = World
    now = datetime(2026, 10, 1)
    db.add_all([
        m.Tenant(id=w.acme, name="Acme", code="acme", status="Active", domain="acme.localhost", created_at=now),
        m.Tenant(id=w.beta, name="Beta", code="beta", status="Active", domain="beta.localhost", created_at=now),
        m.Tenant(id=w.gamma, name="Gamma", code="gamma", status="Active", domain="gamma.localhost", created_at=now),
    ])
    db.add(m.ScormPackage(id=PACKAGE_ID, title="Pkg", launch_file="index.html", modules=[{"id": "sco1", "title": "One", "href": "index.html"}]))
    def course(id_, code, **kw):
        return m.Course(id=id_, code=code, name=f"Course {code}", category="Organization-wide", lms_course_id=f"LMS-{code}", **kw)
    db.add_all([
        course(w.live, "C010", status="Active", approval_status="approved", scorm_package_id=PACKAGE_ID),
        course(w.tenant_made, "C011", status="Active", approval_status="approved", is_tenant_creation=True, tenant_creator_id=w.acme),
        course(w.spare, "C012", status="Active", approval_status="approved"),
        course(w.retired, "C013", status="Inactive", approval_status="approved"),
        course(w.pending, "C014", status="Active", approval_status="pending"),
    ])
    db.add(m.CourseModule(id=w.module, course_id=w.live, order=1, title="Intro", type="text", status="Active", content="<p>hi</p>"))
    db.add_all([
        m.TenantCourse(tenant_id=w.acme, course_id=w.live, source="assigned"),
        m.TenantCourse(tenant_id=w.beta, course_id=w.live, source="purchased"),
        m.TenantCourse(tenant_id=w.acme, course_id=w.tenant_made, source="created"),
    ])
    db.add(lm.Role(id=1, code="learner", name="Learner"))  # test-only; tests that need the real roles add them
    for uid, tid, name in ((w.learner_a, w.acme, "Ann"), (w.learner_b, w.acme, "Bob"), (w.learner_c, w.beta, "Cat")):
        db.add(lm.LmsUser(id=uid, tenant_id=tid, name=name, password_hash="x", role_id=1, is_active=True))
    db.add_all([
        lm.Enrollment(id=w.enr_a, tenant_id=w.acme, user_id=w.learner_a, course_id=w.live, status=EnrollmentStatus.IN_PROGRESS, progress_pct=40),
        lm.Enrollment(id=w.enr_b, tenant_id=w.acme, user_id=w.learner_b, course_id=w.live, status=EnrollmentStatus.COMPLETED, progress_pct=100),
        lm.Enrollment(id=w.enr_c, tenant_id=w.beta, user_id=w.learner_c, course_id=w.live, status=EnrollmentStatus.ENROLLED, progress_pct=0),
        # soft-deleted: must not be counted as affected
        lm.Enrollment(id=w.enr_gone, tenant_id=w.acme, user_id=w.learner_a, course_id=w.tenant_made, status=EnrollmentStatus.ENROLLED, is_active=False),
    ])
    db.commit()
    return w


@pytest.fixture()
def public_client(Session):
    """A TestClient of the app on the test database, not signed in (the public routes and sign-in)."""
    from app.core.database import get_db
    from app.main import app

    def _db():
        s = Session()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_read_db] = _db
    app.dependency_overrides[get_db] = _db
    yield TestClient(app)  # not used as a context manager: the app's startup (DB checks, background loop) never runs
    app.dependency_overrides.clear()


@pytest.fixture()
def admin_client(Session, world, public_client):
    """The same client signed in as an Acme user who holds `privileges` (settings.manage and content.view by default).
    `role` is the role code it signs in with (admin by default)."""
    from app.core.security import current_user
    from app.main import app

    sessions = []

    def make(*privileges: str, user_id: int = world.learner_a, role: str | None = None) -> TestClient:
        def _ctx():
            s = Session()
            sessions.append(s)
            user = s.get(lm.LmsUser, user_id)
            tenant = s.get(m.Tenant, user.tenant_id)
            ctx = AuthContext(user=user, tenant_id=tenant.id, tenant_code=tenant.code, tenant_name=tenant.name, role_id=1,
                              role_code=role or "admin", claims={}, db=s, enable_hr_policies=tenant.enable_hr_policies)
            ctx._privileges = set(privileges or ("settings.manage", "content.view"))
            return ctx

        app.dependency_overrides[current_user] = _ctx
        return public_client

    yield make
    for s in sessions:
        s.close()


@pytest.fixture()
def api(admin_client):
    """`api(user_id)` -> the client signed in as that Acme user with settings.manage and content.view."""
    return lambda user_id: admin_client(user_id=user_id)


@pytest.fixture()
def learner(Session, world):
    """`learner(user_id)` -> (AuthContext, session) for that LMS user, as the LMS auth dependency would build it."""
    sessions = []

    def make(user_id: int):
        s = Session()
        sessions.append(s)
        user = s.get(lm.LmsUser, user_id)
        tenant = s.get(m.Tenant, user.tenant_id)
        return AuthContext(user=user, tenant_id=tenant.id, tenant_code=tenant.code, tenant_name=tenant.name, role_id=1,
                           role_code="employee", claims={}, db=s)

    yield make
    for s in sessions:
        s.close()


def use_certificate(db, course_id: int, certificate_id) -> None:
    """Gives a course (and the tenants that have it) a certificate."""
    db.get(m.Course, course_id).certificate_id = certificate_id
    for tc in db.query(m.TenantCourse).filter(m.TenantCourse.course_id == course_id):
        db.get(m.Tenant, tc.tenant_id).certificate_id = certificate_id
