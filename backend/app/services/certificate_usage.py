"""A certificate template in use can't be deactivated: the courses that issue it must be moved to another template first.
A course points at its template by certificate_id (Course.certificate_id, shared by every version of the template)."""

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from ..models import CertificateTemplate
from ..repositories import certificate_templates as repo


def block_if_in_use(db: Session, template: CertificateTemplate) -> None:
    """Refuses to deactivate a template that courses (any status) still issue (409, naming how many)."""
    courses = repo.courses_using(db, template.certificate_id)
    if courses:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{template.name} is the certificate template of {courses} {'course' if courses == 1 else 'courses'}. "
            f"Choose another certificate template on {'that course' if courses == 1 else 'those courses'} first, then deactivate it.",
        )
