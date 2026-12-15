"""grades and bands queries (the two tables have the same columns, so each query takes the model)."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Band, Course, Grade

Master = type[Grade] | type[Band]


def all_rows(db: Session, model: Master) -> list:
    return list(db.scalars(select(model).order_by(model.id)))


def by_id(db: Session, model: Master, row_id: int):
    return db.get(model, row_id)


def name_taken(db: Session, model: Master, name: str, exclude_id: int | None = None) -> bool:
    stmt = select(model.id).where(func.lower(model.name) == name.lower())
    if exclude_id is not None:
        stmt = stmt.where(model.id != exclude_id)
    return db.scalar(stmt) is not None


def all_courses(db: Session) -> list[Course]:
    return list(db.scalars(select(Course)))


def add(db: Session, row) -> None:
    db.add(row)
