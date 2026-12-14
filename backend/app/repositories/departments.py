"""departments queries."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Department


def active_names(db: Session) -> list[str]:
    stmt = select(Department.name).where(Department.is_active.is_(True)).order_by(Department.id)
    return list(db.scalars(stmt))
