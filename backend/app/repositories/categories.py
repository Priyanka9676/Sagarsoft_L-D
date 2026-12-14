"""course_categories queries."""
from __future__ import annotations

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import Course, CourseCategory


def all_categories(db: Session) -> list[CourseCategory]:
    return list(db.scalars(select(CourseCategory).order_by(CourseCategory.id)))


def active_names(db: Session) -> list[str]:
    """The categories a course can be given, oldest first."""
    stmt = select(CourseCategory.name).where(CourseCategory.is_active.is_(True)).order_by(CourseCategory.id)
    return list(db.scalars(stmt))


def rename_on_courses(db: Session, old: str, new: str) -> None:
    db.execute(update(Course).where(Course.category == old).values(category=new))


def by_id(db: Session, category_id: int) -> CourseCategory | None:
    return db.get(CourseCategory, category_id)


def name_taken(db: Session, name: str, exclude_id: int | None = None) -> bool:
    stmt = select(CourseCategory.id).where(func.lower(CourseCategory.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(CourseCategory.id != exclude_id)
    return db.scalar(stmt) is not None


def course_counts(db: Session) -> dict[str, int]:
    """{category name: number of courses tagged with it}."""
    rows = db.execute(
        select(Course.category, func.count()).group_by(Course.category)
    )
    return {category: int(n) for category, n in rows}


def add(db: Session, category: CourseCategory) -> None:
    db.add(category)
