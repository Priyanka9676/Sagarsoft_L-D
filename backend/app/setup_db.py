"""Sets up the database of the application: schema, tables, reference data, the one tenant and its first admin.

    python -m app.setup_db --tenant-name Sagarsoft --tenant-code SAGARSOFT --domain localhost:5174

Run by hand from the project root. Safe to re-run: what already exists is left as it is. The admin's temporary password is
printed once and stored nowhere else (to reset it later: python -m app.seed.create_tenant_admin).
"""
import argparse
import re
from pathlib import Path

from sqlalchemy import inspect, select, text

from . import models as m, models as lm
from .core.config import get_settings
from .core.constants import CAPABILITY_CATEGORIES
from .core.database import Base, SessionLocal, engine
from .repositories import notifications as notification_repo
from .core.security import generate_temp_password, hash_password
from .services.notifications import catalog as notification_catalog
from .services.certificate_template_ref import DEFAULT_TEMPLATE_NAME
from .services.certificates import DEFAULT_DESIGN

SQL_DIR = Path(__file__).resolve().parent.parent / "sql_change_scripts"
# Reference data and indexes the models don't declare, in this order. Each can be run again.
SQL_FILES = (
    "initial_data/02_lms_rbac_and_templates.sql",  # roles, privileges and each role's default privileges
    "01-12-2026/lms_policy_privileges.sql",
    "18-11-2026/certificate_templates_is_default.sql",
    "03-12-2026/lms_notifications.sql",  # notification columns of older tables, announcement privilege, renamed types
    "04-12-2026/course_catalog_search.sql",  # the course catalog columns of an older courses table
    "04-12-2026/lms_calendar.sql",  # users.time_zone of an older users table, the calendar privilege
    "07-12-2026/notification_email_design.sql",  # the new e-mail bodies, for template rows nobody edited
    "08-12-2026/lms_employee_history.sql",  # the Employee Training History privilege (Admin, HR)
    "09-12-2026/lms_roles_super_admin_l_and_d.sql",  # the Super Admin and L&D roles and their default privileges
)


def create_tables() -> None:
    st = get_settings()
    with engine.begin() as conn:
        for schema in sorted({st.db_schema, st.lms_schema}):
            conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
    # A Super Admin table of the same name would be left as it is, and the application would fail on it later.
    inspector = inspect(engine)
    for table in ("certificates", "scorm_progress"):
        if inspector.has_table(table, schema=st.lms_schema) and "tenant_id" not in {
            c["name"] for c in inspector.get_columns(table, schema=st.lms_schema)
        }:
            raise SystemExit(
                f"{st.lms_schema}.{table} is still the Super Admin's table. Run "
                "sql_change_scripts/02-12-2026/single_tenant_drop_super_admin_tables.sql first."
            )
    Base.metadata.create_all(engine)


def run_sql_files() -> None:
    """The scripts name the schemas kan (KANVAS_DB_SCHEMA) and tnt (KANVAS_LMS_SCHEMA)."""
    st = get_settings()
    for name in SQL_FILES:
        sql = (SQL_DIR / name).read_text("utf-8")
        sql = re.sub(r"\bkan\.", f"{st.db_schema}.", sql)
        sql = re.sub(r"\btnt\.", f"{st.lms_schema}.", sql)
        with engine.connect() as conn:
            # as plain text (no bound parameters), so a % or : in the data is not read as a placeholder
            conn.connection.cursor().execute(sql)
            conn.connection.commit()


def seed_reference_data(db) -> None:
    have = set(db.scalars(select(m.CourseCategory.name)))
    for type_, code, name in CAPABILITY_CATEGORIES:
        if name not in have:
            db.add(m.CourseCategory(name=name, type=type_, code=code))
    # what a course without a certificate template of its own draws; certificates can't be issued without it
    if db.scalar(select(m.CertificateTemplate.id).where(m.CertificateTemplate.is_default.is_(True))) is None:
        db.add(m.CertificateTemplate(
            name=DEFAULT_TEMPLATE_NAME, logo=DEFAULT_DESIGN.logo, colors=list(DEFAULT_DESIGN.colors),
            signatures=list(DEFAULT_DESIGN.signatures), is_default=True,
        ))


def seed_notification_templates(db) -> list[str]:
    """A default row (tenant_id NULL) for every notification type that has none, from the built-in texts in
    app/services/notifications/catalog.py. The in-app texts and delivery settings stay NULL (= the built-in defaults),
    so later improvements to those defaults reach every type nobody changed. Returns the keys it added."""
    have = notification_repo.default_template_keys(db)
    added = []
    for spec in notification_catalog.SPECS.values():
        if spec.event.value not in have:
            db.add(lm.NotificationTemplate(
                tenant_id=None, template_key=spec.event.value, name=spec.name, subject=spec.subject, body_html=spec.body_html,
            ))
            added.append(spec.event.value)
    return added


def ensure_tenant(db, name: str, code: str, domain: str) -> m.Tenant:
    tenant = db.scalars(select(m.Tenant).order_by(m.Tenant.id)).first()
    if tenant is None:
        # user_limit 0: no limit
        tenant = m.Tenant(name=name, code=code, domain=domain.lower(), status="Active", user_limit=0, enable_hr_policies=True)
        db.add(tenant)
        db.flush()
        print(f"Tenant created: {tenant.name} (id {tenant.id})")
    else:
        print(f"Tenant already there: {tenant.name} (id {tenant.id})")
    return tenant


def ensure_admin(db, tenant: m.Tenant, employee_code: str, name: str, role_code: str = "admin", label: str = "Admin") -> None:
    """The first user of a role (the Admin, the Super Admin), unless the role already has one."""
    role = db.scalars(select(lm.Role).where(lm.Role.code == role_code)).one()
    exists = db.scalar(select(lm.LmsUser.id).where(lm.LmsUser.tenant_id == tenant.id, lm.LmsUser.role_id == role.id))
    if exists is not None:
        print(f"A {label} already exists; none created.")
        return
    password = generate_temp_password()
    db.add(lm.LmsUser(
        tenant_id=tenant.id, employee_code=employee_code, name=name, password_hash=hash_password(password), role_id=role.id,
    ))
    print(f"{label} created: employee code {employee_code}, temporary password (shown once): {password}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tenant-name", default="Sagarsoft")
    ap.add_argument("--tenant-code", default="SAGARSOFT")
    ap.add_argument("--domain", default="localhost:5174", help="host (and port) the web app is opened on")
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
        tenant = ensure_tenant(db, args.tenant_name, args.tenant_code, args.domain)
        ensure_admin(db, tenant, args.super_admin_code, args.super_admin_name, "super_admin", "Super Admin")
        ensure_admin(db, tenant, args.admin_code, args.admin_name)
        db.commit()


if __name__ == "__main__":
    main()
