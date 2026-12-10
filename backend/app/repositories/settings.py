"""settings queries (key -> jsonb value, one row per key)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Setting


def active_values(db: Session) -> dict[str, object]:
    """key -> value of the active settings."""
    return {r.key: r.value for r in db.scalars(select(Setting).where(Setting.is_active.is_(True)))}


def rows_by_key(db: Session) -> dict[str, Setting]:
    """key -> row of every setting row, active or not (for upserts)."""
    return {r.key: r for r in db.scalars(select(Setting))}


def add(db: Session, row: Setting) -> None:
    db.add(row)
