"""SCORM package rows (scorm_packages): insert, and the uploads never attached to a course or module."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Course, CourseModule, ScormPackage


def add(db: Session, pkg: ScormPackage) -> None:
    db.add(pkg)


def orphans(db: Session, uploaded_before: datetime) -> list[ScormPackage]:
    """Packages uploaded before `uploaded_before` that neither a course nor a module points at."""
    return list(
        db.scalars(
            select(ScormPackage).where(
                ScormPackage.created_at < uploaded_before,
                ~select(Course.id).where(Course.scorm_package_id == ScormPackage.id).exists(),
                ~select(CourseModule.id).where(CourseModule.scorm_package_id == ScormPackage.id).exists(),
            )
        )
    )


def delete(db: Session, pkg: ScormPackage) -> None:
    db.delete(pkg)
