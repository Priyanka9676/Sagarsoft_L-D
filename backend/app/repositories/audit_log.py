"""audit_log queries (reading; services/audit.py writes)."""
from __future__ import annotations

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from ..core.utils import escape_like
from ..models import LmsAuditLog, LmsUser
from ..schemas.common import DateRange


def _search(tenant_id: int, q: str | None, entity_type: str | None, date_range: DateRange) -> Select:
    stmt = (
        select(LmsAuditLog, LmsUser.name)
        .outerjoin(LmsUser, (LmsUser.id == LmsAuditLog.actor_user_id) & (LmsUser.tenant_id == LmsAuditLog.tenant_id))
        .where(LmsAuditLog.tenant_id == tenant_id)
    )
    if entity_type:
        stmt = stmt.where(LmsAuditLog.entity_type == entity_type)
    if q and q.strip():
        # actions are stored as course_created; a search for "course created" finds them too
        like = "%" + escape_like(q.strip()) + "%"
        stmt = stmt.where(or_(
            LmsAuditLog.action.ilike(like, escape="\\"),
            func.replace(LmsAuditLog.action, "_", " ").ilike(like, escape="\\"),
            LmsUser.name.ilike(like, escape="\\"),
        ))
    return date_range.apply(stmt, LmsAuditLog.created_at)


def _rows(db: Session, stmt: Select, limit: int, offset: int = 0) -> list[tuple[LmsAuditLog, str | None]]:
    ordered = stmt.order_by(LmsAuditLog.created_at.desc(), LmsAuditLog.id.desc()).limit(limit).offset(offset)
    return [(entry, name) for entry, name in db.execute(ordered)]


def page(
    db: Session, tenant_id: int, *, q: str | None, entity_type: str | None, date_range: DateRange, limit: int, offset: int,
) -> tuple[list[tuple[LmsAuditLog, str | None]], int]:
    stmt = _search(tenant_id, q, entity_type, date_range)
    total = db.scalar(select(func.count()).select_from(stmt.with_only_columns(LmsAuditLog.id).subquery())) or 0
    return _rows(db, stmt, limit, offset), total


def for_export(
    db: Session, tenant_id: int, *, q: str | None, entity_type: str | None, date_range: DateRange, limit: int,
) -> list[tuple[LmsAuditLog, str | None]]:
    return _rows(db, _search(tenant_id, q, entity_type, date_range), limit)


def entity_types(db: Session, tenant_id: int) -> list[str]:
    stmt = select(LmsAuditLog.entity_type).where(LmsAuditLog.tenant_id == tenant_id, LmsAuditLog.entity_type.is_not(None))
    return sorted(db.scalars(stmt.distinct()))


def add(db: Session, entry: LmsAuditLog) -> None:
    """Insert an audit entry in the caller's transaction."""
    db.add(entry)
