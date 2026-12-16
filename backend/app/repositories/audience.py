"""job_titles queries."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Band, Grade, JobTitle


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
