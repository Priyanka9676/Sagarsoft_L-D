"""Sets up the database of the application: schema, tables, reference data and the first admin and super admin.

    python -m app.setup_db

Run by hand from the project root. Safe to re-run: what already exists is left as it is. The temporary passwords are
printed once and stored nowhere else (to reset one later: python -m app.seed.create_user).
"""
import argparse
import re
from pathlib import Path

from sqlalchemy import select, text

from . import models as m
from .core.config import get_settings
from .core.constants import DEFAULT_BANDS, DEFAULT_CATEGORIES, DEFAULT_DEPARTMENTS, DEFAULT_GRADES, DEFAULT_JOB_TITLES
from .core.database import Base, SessionLocal, engine
from .core.security import generate_temp_password, hash_password
from .notifications.repositories import store as notification_repo
from .services.certificate_template_ref import DEFAULT_TEMPLATE_NAME
from .services.certificates import DEFAULT_DESIGN
from .notifications.services import catalog as notification_catalog

SQL_DIR = Path(__file__).resolve().parent.parent / "sql_change_scripts"
# Reference data the models don't declare, run after the tables exist. It can be run again.
SQL_FILES = (
    "initial_data/03_rbac_seed.sql",  # roles, privileges and each role's default privileges
)


def create_tables() -> None:
    with engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{get_settings().db_schema}"'))
    Base.metadata.create_all(engine)


def run_sql_files() -> None:
    """The scripts name the schema kan (KANVAS_DB_SCHEMA)."""
    st = get_settings()
    for name in SQL_FILES:
        sql = (SQL_DIR / name).read_text("utf-8")
        sql = re.sub(r"\bkan\.", f"{st.db_schema}.", sql)
        with engine.connect() as conn:
            # as plain text (no bound parameters), so a % or : in the data is not read as a placeholder
            conn.connection.cursor().execute(sql)
            conn.connection.commit()


def seed_reference_data(db) -> None:
    lists = (
        (m.CourseCategory, DEFAULT_CATEGORIES), (m.Department, DEFAULT_DEPARTMENTS), (m.Band, DEFAULT_BANDS),
        (m.Grade, DEFAULT_GRADES),
    )
    for model, names in lists:
        have = set(db.scalars(select(model.name)))
        db.add_all([model(name=name) for name in names if name not in have])
    db.flush()  # the job titles point at the bands and grades
    bands = dict(db.execute(select(m.Band.name, m.Band.id)).all())
    grades = dict(db.execute(select(m.Grade.name, m.Grade.id)).all())
    have = set(db.scalars(select(m.JobTitle.name)))
    db.add_all([
        m.JobTitle(name=name, org=org, band_id=bands[band], grade_id=grades[grade])
        for name, org, band, grade in DEFAULT_JOB_TITLES if name not in have
    ])
    # what a course without a certificate template of its own draws; certificates can't be issued without it
    if db.scalar(select(m.CertificateTemplate.id).where(m.CertificateTemplate.is_default.is_(True))) is None:
        db.add(m.CertificateTemplate(
            name=DEFAULT_TEMPLATE_NAME, logo=DEFAULT_DESIGN.logo, colors=list(DEFAULT_DESIGN.colors),
            signatures=list(DEFAULT_DESIGN.signatures), is_default=True,
        ))


def seed_notification_templates(db) -> list[str]:
    """A default row (is_default) for every notification type that has none, from the built-in texts in
    app/notifications/services/catalog.py. The in-app texts and delivery settings stay NULL (= the built-in defaults),
    so later improvements to those defaults reach every type nobody changed. Returns the keys it added."""
    have = notification_repo.default_template_keys(db)
    added = []
    for spec in notification_catalog.SPECS.values():
        if spec.event.value not in have:
            db.add(m.NotificationTemplate(
                is_default=True, template_key=spec.event.value, name=spec.name, subject=spec.subject, body_html=spec.body_html,
            ))
            added.append(spec.event.value)
    return added


def ensure_admin(db, employee_code: str, name: str, role_code: str = "admin", label: str = "Admin") -> None:
    """The first user of a role (the Admin, the Super Admin), unless the role already has one."""
    role = db.scalars(select(m.Role).where(m.Role.code == role_code)).one()
    if db.scalar(select(m.LmsUser.id).where(m.LmsUser.role_id == role.id)) is not None:
        print(f"A {label} already exists; none created.")
        return
    password = generate_temp_password()
    db.add(m.LmsUser(employee_code=employee_code, name=name, password_hash=hash_password(password), role_id=role.id))
    print(f"{label} created: employee code {employee_code}, temporary password (shown once): {password}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--admin-code", default="ADMIN001")
    ap.add_argument("--admin-name", default="Sagarsoft Admin")
    ap.add_argument("--super-admin-code", default="SUPERADMIN001")
    ap.add_argument("--super-admin-name", default="Sagarsoft Super Admin")
    args = ap.parse_args()
    create_tables()
    run_sql_files()
    with SessionLocal() as db:
        seed_reference_data(db)
        added = seed_notification_templates(db)
        if added:
            print(f"Notification types added: {', '.join(added)}")
        ensure_admin(db, args.super_admin_code, args.super_admin_name, "super_admin", "Super Admin")
        ensure_admin(db, args.admin_code, args.admin_name)
        db.commit()


if __name__ == "__main__":
    main()
