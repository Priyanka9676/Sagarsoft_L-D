"""Certificate template queries: which templates may be used, and which courses issue each one."""
from __future__ import annotations

import uuid

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import CertificateTemplate, Course


def course_form_options(db: Session) -> list[tuple[int, uuid.UUID, str, bool]]:
    """(id, certificate_id, name, is_default) of the current, active templates a course can use, by name."""
    return [
        tuple(row)
        for row in db.execute(
            select(CertificateTemplate.id, CertificateTemplate.certificate_id, CertificateTemplate.name, CertificateTemplate.is_default)
            .where(CertificateTemplate.is_current.is_(True), CertificateTemplate.is_active.is_(True))
            .order_by(CertificateTemplate.name)
        )
    ]


def course_names_by_certificate(db: Session) -> dict[uuid.UUID, list[str]]:
    """Certificate id -> the names of the courses that issue it."""
    rows = db.execute(select(Course.certificate_id, Course.name))
    used: dict[uuid.UUID, list[str]] = {}
    for certificate_id, course in rows:
        if certificate_id is not None:
            used.setdefault(certificate_id, []).append(course)
    return used


def listed(db: Session) -> list[CertificateTemplate]:
    """The current versions of every template (any status, the default included), by name."""
    return list(
        db.scalars(select(CertificateTemplate).where(CertificateTemplate.is_current.is_(True)).order_by(CertificateTemplate.name))
    )


def add(db: Session, template: CertificateTemplate) -> None:
    db.add(template)


def default_template_id(db: Session) -> int | None:
    """The id of the one row marked is_default; None when no row is marked."""
    return db.scalars(select(CertificateTemplate.id).where(CertificateTemplate.is_default.is_(True))).first()


def default_certificate_id(db: Session) -> uuid.UUID | None:
    return db.scalars(select(CertificateTemplate.certificate_id).where(CertificateTemplate.is_default.is_(True))).first()


def current_version(db: Session, certificate_id: uuid.UUID) -> CertificateTemplate | None:
    """The current (is_current) version of a certificate."""
    return db.scalars(
        select(CertificateTemplate).where(CertificateTemplate.certificate_id == certificate_id, CertificateTemplate.is_current.is_(True))
    ).first()


def current_name_taken(db: Session, name: str, *, other_than: uuid.UUID | None = None) -> bool:
    """Whether a CURRENT template has this name, in any case (another certificate than `other_than`)."""
    conditions = [func.lower(CertificateTemplate.name) == name.lower(), CertificateTemplate.is_current.is_(True)]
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


def retire_versions(db: Session, certificate_id: uuid.UUID) -> None:
    """Mark every version of a certificate as replaced (and take its default mark); the session is told about the change."""
    db.execute(
        update(CertificateTemplate)
        .where(CertificateTemplate.certificate_id == certificate_id)
        .values(is_current=False, is_default=False)
        .execution_options(synchronize_session="fetch")
    )
