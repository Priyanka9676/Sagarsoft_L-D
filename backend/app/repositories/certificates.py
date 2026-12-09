"""lms.certificates queries: idempotent insert (one certificate per enrolment) and lookups."""
from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..models import CertificateTemplate, Tenant, LmsCertificate


def tenant_code(db: Session, tenant_id: int) -> str:
    """The tenant's code as stored; '' for an unknown tenant."""
    return db.scalar(select(Tenant.code).where(Tenant.id == tenant_id)) or ""


def insert_if_absent(db: Session, values: dict) -> int | None:
    """INSERT ... ON CONFLICT (enrollment_id) DO NOTHING. The new id, or None when the enrolment already had one
    (safe under concurrency: the second writer gets None and reads the first one's row)."""
    t = LmsCertificate.__table__
    return db.execute(pg_insert(t).values(**values).on_conflict_do_nothing(index_elements=["enrollment_id"]).returning(t.c.id)).scalar()


def set_number(db: Session, certificate_id: int, number: str) -> None:
    t = LmsCertificate.__table__
    db.execute(update(t).where(t.c.id == certificate_id).values(number=number))


def by_enrollment(db: Session, enrollment_id: int) -> LmsCertificate | None:
    return db.scalars(select(LmsCertificate).where(LmsCertificate.enrollment_id == enrollment_id)).first()


def template_by_id(db: Session, template_id: int) -> CertificateTemplate | None:
    """The certificate template a course or an issued certificate points at (certificate_templates_id)."""
    return db.get(CertificateTemplate, template_id)


def default_template(db: Session) -> CertificateTemplate | None:
    """The default template: what a certificate without a template of its own is drawn from. The one row marked is_default,
    and only that (never found by name)."""
    return db.scalars(select(CertificateTemplate).where(CertificateTemplate.is_default.is_(True))).first()


def reload(db: Session, cert: LmsCertificate) -> None:
    """Read the row again (columns another statement changed in this transaction)."""
    db.refresh(cert)
