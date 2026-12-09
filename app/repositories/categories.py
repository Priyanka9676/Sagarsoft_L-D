"""course_categories queries."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Course, CourseCategory, TenantCourse


def all_categories(db: Session) -> list[CourseCategory]:
    return list(db.scalars(select(CourseCategory)))


def by_id(db: Session, category_id: int) -> CourseCategory | None:
    return db.get(CourseCategory, category_id)


def name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    stmt = select(CourseCategory.id).where(func.lower(CourseCategory.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(CourseCategory.id != exclude_id)
    return db.scalar(stmt) is not None


def course_counts(db: Session, tenant_id: int) -> dict[str, int]:
    """{category type: number of courses tagged with it}."""
    rows = db.execute(
        select(Course.category, func.count())
        .join(TenantCourse, TenantCourse.course_id == Course.id)
        .where(TenantCourse.tenant_id == tenant_id)
        .group_by(Course.category)
    )
    return {category: int(n) for category, n in rows}


def add(db: Session, category: CourseCategory) -> None:
    db.add(category)
