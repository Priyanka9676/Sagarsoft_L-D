"""Certificate template queries for a tenant: which templates it may use, and which of its courses issue each one."""
from __future__ import annotations

import uuid

from sqlalchemy import ColumnElement, and_, func, select, update
from sqlalchemy.orm import Session

from ..models import CertificateTemplate, Course, Tenant, TenantCourse


def usable_by(tenant_id: int) -> ColumnElement[bool]:
    """The templates a tenant sees and its courses may pick: only the ones that tenant made in its LMS (Admin Panel >
    Certificate). Kanvas's templates, the default included, and other tenants' are kept apart: the default is seen on the
    Kanvas side only (a course with no template of its own is still drawn from it). This is the list GET
    /lms/certificate-templates gives."""
    return and_(CertificateTemplate.tenant_id == tenant_id, CertificateTemplate.is_tenant_creation.is_(True))


def course_form_options(db: Session, tenant_id: int) -> list[tuple[int, uuid.UUID, str, bool]]:
    """(id, certificate_id, name, is_default) of the active templates a tenant course can use, by name."""
    return [
        tuple(row)
        for row in db.execute(
            select(CertificateTemplate.id, CertificateTemplate.certificate_id, CertificateTemplate.name, CertificateTemplate.is_default)
            .where(CertificateTemplate.is_active.is_(True), CertificateTemplate.status == "Active", usable_by(tenant_id))
            .order_by(CertificateTemplate.name)
        )
    ]


def course_names_by_certificate(db: Session, tenant_id: int) -> dict[uuid.UUID, list[str]]:
    """Certificate id -> the names of the tenant's courses that issue it."""
    rows = db.execute(
        select(Course.certificate_id, Course.name)
        .join(TenantCourse, TenantCourse.course_id == Course.id)
        .where(TenantCourse.tenant_id == tenant_id)
    )
    used: dict[uuid.UUID, list[str]] = {}
    for certificate_id, course in rows:
        if certificate_id is not None:
            used.setdefault(certificate_id, []).append(course)
    return used


def listed_for(db: Session, tenant_id: int) -> list[CertificateTemplate]:
    """The active templates this tenant saved, and the default template, by name."""
    return list(
        db.scalars(
            select(CertificateTemplate)
            .where(CertificateTemplate.is_active.is_(True), usable_by(tenant_id) | CertificateTemplate.is_default.is_(True))
            .order_by(CertificateTemplate.name)
        )
    )


def add(db: Session, template: CertificateTemplate) -> None:
    db.add(template)


def default_template_id(db: Session) -> int | None:
    """The id of the one row marked is_default; None when no row is marked."""
    return db.scalars(select(CertificateTemplate.id).where(CertificateTemplate.is_default.is_(True))).first()


def default_certificate_id(db: Session) -> uuid.UUID | None:
    return db.scalars(select(CertificateTemplate.certificate_id).where(CertificateTemplate.is_default.is_(True))).first()


def active_version(db: Session, certificate_id: uuid.UUID) -> CertificateTemplate | None:
    """The current (is_active) version of a certificate."""
    return db.scalars(
        select(CertificateTemplate).where(CertificateTemplate.certificate_id == certificate_id, CertificateTemplate.is_active.is_(True))
    ).first()


def tenant_certificate_id(db: Session, tenant_id: int) -> uuid.UUID | None:
    """tenants.certificate_id: the certificate the tenant's catalog courses issue (None: the default template's)."""
    return db.scalar(select(Tenant.certificate_id).where(Tenant.id == tenant_id))


def _same_owner(tenant_id: int | None) -> ColumnElement[bool]:
    """The names a template competes with: a tenant's template only with that tenant's own, a catalog template (tenant_id
    None) only with the catalog ones (is_tenant_creation false)."""
    if tenant_id is None:
        return CertificateTemplate.is_tenant_creation.is_(False)
    return CertificateTemplate.tenant_id == tenant_id


def active_name_taken(db: Session, name: str, owner_tenant_id: int | None, *, other_than: uuid.UUID | None = None) -> bool:
    """Whether an ACTIVE template of the same owner has this name, in any case (another certificate than `other_than`)."""
    conditions = [
        func.lower(CertificateTemplate.name) == name.lower(), CertificateTemplate.is_active.is_(True), _same_owner(owner_tenant_id),
    ]
    if other_than is not None:
        conditions.append(CertificateTemplate.certificate_id != other_than)
    return db.scalars(select(CertificateTemplate.id).where(*conditions)).first() is not None


def courses_using(db: Session, certificate_id: uuid.UUID) -> int:
    """How many courses (any status) issue this certificate."""
    return db.scalar(select(func.count()).select_from(Course).where(Course.certificate_id == certificate_id)) or 0


def lock(db: Session, template: CertificateTemplate) -> None:
    """Re-read the row FOR UPDATE: a second edit at the same moment waits for the first."""
    db.refresh(template, with_for_update=True)


def latest_version(db: Session, certificate_id: uuid.UUID) -> int | None:
    return db.scalar(select(func.max(CertificateTemplate.version)).where(CertificateTemplate.certificate_id == certificate_id))


def deactivate_versions(db: Session, certificate_id: uuid.UUID) -> None:
    """Switch off every version of a certificate (and its default mark); the session is told about the change."""
    db.execute(
        update(CertificateTemplate)
        .where(CertificateTemplate.certificate_id == certificate_id)
        .values(is_active=False, is_default=False)
        .execution_options(synchronize_session="fetch")
    )
