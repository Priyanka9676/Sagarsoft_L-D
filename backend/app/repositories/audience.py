"""job_titles queries, and the SQL condition for the courses one employee may see."""
from __future__ import annotations

import json
from dataclasses import dataclass

from sqlalchemy import Text, and_, cast, func, or_, select
from sqlalchemy.orm import Session

from ..models import Band, Course, Enrollment, Grade, JobTitle


@dataclass(frozen=True)
class Viewer:
    """An employee looking at courses: their organisation and chart box, both None without a listed job title."""
    user_id: int
    org: str | None = None
    cell: str | None = None


def visible_to(viewer: Viewer):
    """The courses meant for the viewer, plus those they are already enrolled in."""
    cells = cast(Course.audience_cells, Text)
    org_ok = Course.audience_org.is_(None)
    cell_ok = cells == "[]"
    if viewer.org is not None:
        org_ok = or_(org_ok, Course.audience_org == viewer.org)
        cell_ok = or_(cell_ok, cells.contains(json.dumps(viewer.cell), autoescape=True))
    enrolled = select(Enrollment.course_id).where(Enrollment.user_id == viewer.user_id, Enrollment.is_active.is_(True))
    return or_(and_(org_ok, cell_ok), Course.id.in_(enrolled))


def titles(db: Session) -> list[JobTitle]:
    return list(db.scalars(select(JobTitle).where(JobTitle.is_active.is_(True)).order_by(JobTitle.id)))


def title_rows(db: Session) -> list[tuple[str, str, str, str]]:
    """(title, organisation, band name, grade name) of the active titles, in chart order."""
    stmt = (
        select(JobTitle.name, JobTitle.org, Band.name, Grade.name)
        .join(Band, Band.id == JobTitle.band_id).join(Grade, Grade.id == JobTitle.grade_id)
        .where(JobTitle.is_active.is_(True)).order_by(JobTitle.id)
    )
    return [tuple(r) for r in db.execute(stmt).all()]


def title_named(db: Session, name: str) -> JobTitle | None:
    stmt = select(JobTitle).where(func.lower(JobTitle.name) == name.strip().lower(), JobTitle.is_active.is_(True))
    return db.scalar(stmt)


def chart_rows(db: Session, model) -> list:
    """The bands or grades, switched-off ones included, in chart order."""
    return list(db.scalars(select(model).order_by(model.id)))
