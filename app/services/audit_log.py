"""The audit log page: what was done, by whom and when, with an Excel / CSV export (itself audited)."""
from __future__ import annotations

import json
from datetime import date

from fastapi import HTTPException, Request, Response, status

from ..core.utils import fmt_datetime, to_local, utcnow
from ..models import LmsAuditLog
from ..repositories import audit_log as repo
from ..schemas.common import DateRange, PageParams
from ..schemas.platform import AuditEntryOut, AuditPageOut
from ..core.security import AuthContext
from . import audit
from .report_exports import render_grid

EXPORT_LIMIT = 50_000
COLUMNS = ["Date & Time", "Action", "Area", "Performed By", "Role", "Outcome", "Details", "IP Address"]
WIDTHS = [20, 30, 20, 24, 12, 12, 60, 18]


def _range(date_from: date | None, date_to: date | None) -> DateRange:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The start date is after the end date")
    return DateRange(date_from, date_to)


def _entry(row: LmsAuditLog, name: str | None) -> AuditEntryOut:
    return AuditEntryOut(
        id=row.id, created_at=row.created_at, action=row.action, entity_type=row.entity_type, entity_id=row.entity_id,
        outcome=str(row.outcome), performed_by=name, role=row.actor_role, ip_address=row.ip_address, details=row.details,
    )


def page(
    ctx: AuthContext, *, q: str | None, entity_type: str | None, date_from: date | None, date_to: date | None, p: PageParams,
) -> AuditPageOut:
    found, total = repo.page(
        ctx.db, ctx.tenant_id, q=q, entity_type=entity_type, date_range=_range(date_from, date_to),
        limit=p.page_size, offset=p.offset,
    )
    return AuditPageOut(
        items=[_entry(row, name) for row, name in found], total=total, page=p.page, page_size=p.page_size,
        entity_types=repo.entity_types(ctx.db, ctx.tenant_id),
    )


def export(
    ctx: AuthContext, request: Request | None, fmt: str, *, q: str | None, entity_type: str | None, date_from: date | None,
    date_to: date | None,
) -> Response:
    found = repo.for_export(
        ctx.db, ctx.tenant_id, q=q, entity_type=entity_type, date_range=_range(date_from, date_to), limit=EXPORT_LIMIT,
    )
    grid: list[list] = [COLUMNS]
    for row, name in found:
        grid.append([
            fmt_datetime(row.created_at), row.action.replace("_", " ").capitalize(), (row.entity_type or "").replace("_", " "),
            name or "", row.actor_role or "", str(row.outcome),
            json.dumps(row.details, ensure_ascii=False) if row.details else "", row.ip_address or "",
        ])
    audit.record(
        ctx.db, request, action="audit_log_exported", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="audit_log", details={"format": fmt, "entries": len(found)},
    )
    ctx.db.commit()
    return render_grid(fmt, f"audit-log_{to_local(utcnow()):%Y-%m-%d}", grid, header_rows=[0], table=True, widths=WIDTHS)
