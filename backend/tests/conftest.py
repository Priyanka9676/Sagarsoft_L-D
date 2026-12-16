"""Test harness: the whole schema in one in-memory SQLite database, so tests never touch a shared Postgres.

The schema the models use (KANVAS_DB_SCHEMA) is an ATTACHed in-memory database on one shared connection (StaticPool). The few Postgres-only column types are rendered as their nearest SQLite type. Tests seed
their own rows and talk to the real routers (FastAPI TestClient, auth dependency overridden) or to the LMS services
directly with an AuthContext - the same code paths a request takes.
"""
from __future__ import annotations

import uuid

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
from app.core.constants import DEFAULT_CATEGORIES, DEFAULT_DEPARTMENTS  # noqa: E402
from app.core.database import Base, get_read_db  # noqa: E402
from app import models as m  # noqa: E402
from app import models as lm  # noqa: E402  (the same module: older tests use both names)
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
        conn.execute(f"ATTACH DATABASE ':memory:' AS \"{st.db_schema}\"")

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
    """Ids of the seeded rows (one organisation)."""

    admin_id = 1000  # the user the `api` client is signed in as (learner_a)
    live = 10  # Active, with a module and a SCORM package
    tenant_made = 11  # Active
    spare = 12  # Active
    retired = 13  # Inactive
    module = 100
    learner_a, learner_b = 1000, 1001
    enr_a, enr_b, enr_gone = 5000, 5001, 5003


@pytest.fixture()
def world(db) -> type[World]:
    w = World
    db.add(m.ScormPackage(id=PACKAGE_ID, title="Pkg", launch_file="index.html", modules=[{"id": "sco1", "title": "One", "href": "index.html"}]))
    db.add_all([m.CourseCategory(name=name) for name in DEFAULT_CATEGORIES])
    # the real list, plus the short names the user and policy tests use
    db.add_all([m.Department(name=name) for name in (*DEFAULT_DEPARTMENTS, "Finance", "HR", "Ops", "People", "QA", "Sales", "Food 2 Go")])
    db.add_all([
        m.JobTitle(name=name, org="Tech", band_id=0, grade_id=0)
        for name in ("Tester", "Head Chef", "Chef", "Lead", "Engineer", "Senior Engineer", "Developer", "Manager")
    ])
    def course(id_, code, **kw):
        return m.Course(id=id_, code=code, name=f"Course {code}", category="Technical", **kw)
    db.add_all([
        course(w.live, "C010", is_active=True, scorm_package_id=PACKAGE_ID),
        course(w.tenant_made, "C011", is_active=True),
        course(w.spare, "C012", is_active=True),
        course(w.retired, "C013", is_active=False),
    ])
    db.add(m.CourseModule(id=w.module, course_id=w.live, order=1, title="Intro", type="text", is_active=True, content="<p>hi</p>"))
    db.add(lm.Role(id=1, code="learner", name="Learner"))  # test-only; tests that need the real roles add them
    for uid, name in ((w.learner_a, "Ann"), (w.learner_b, "Bob")):
        db.add(lm.LmsUser(id=uid, name=name, password_hash="x", role_id=1, is_active=True))
    db.add_all([
        lm.Enrollment(id=w.enr_a, user_id=w.learner_a, course_id=w.live, status=EnrollmentStatus.IN_PROGRESS, progress_pct=40),
        lm.Enrollment(id=w.enr_b, user_id=w.learner_b, course_id=w.live, status=EnrollmentStatus.COMPLETED, progress_pct=100),
        # soft-deleted: must not be counted as affected
        lm.Enrollment(id=w.enr_gone, user_id=w.learner_a, course_id=w.tenant_made, status=EnrollmentStatus.ENROLLED, is_active=False),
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
    """The same client signed in as a user who holds `privileges` (the administration and content privileges by default).
    `role` is the role code it signs in with (admin by default)."""
    from app.core.security import current_user
    from app.main import app

    sessions = []

    def make(*privileges: str, user_id: int = world.learner_a, role: str | None = None) -> TestClient:
        def _ctx():
            s = Session()
            sessions.append(s)
            user = s.get(lm.LmsUser, user_id)
            ctx = AuthContext(user=user, role_id=1, role_code=role or "admin", claims={}, db=s)
            ctx._privileges = set(privileges or (
                "settings.manage", "content.view", "course_category.manage", "audit_log.view", "course.approve",
            ))
            return ctx

        app.dependency_overrides[current_user] = _ctx
        return public_client

    yield make
    for s in sessions:
        s.close()


@pytest.fixture()
def api(admin_client):
    """`api(user_id)` -> the client signed in as that user with the administration and content privileges."""
    return lambda user_id: admin_client(user_id=user_id)


@pytest.fixture()
def learner(Session, world):
    """`learner(user_id)` -> (AuthContext, session) for that LMS user, as the LMS auth dependency would build it."""
    sessions = []

    def make(user_id: int):
        s = Session()
        sessions.append(s)
        user = s.get(lm.LmsUser, user_id)
        return AuthContext(user=user, role_id=1, role_code="employee", claims={}, db=s)

    yield make
    for s in sessions:
        s.close()


def use_certificate(db, course_id: int, certificate_id) -> None:
    """Gives a course a certificate."""
    db.get(m.Course, course_id).certificate_id = certificate_id
