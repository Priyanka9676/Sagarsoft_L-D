"""/lms/audit-log (settings.manage)."""
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request

from ..schemas.common import PageParams
from ..schemas.platform import AuditPageOut
from ..core.security import AuthContext, require_privilege
from ..services import audit_log as service

router = APIRouter(prefix="/audit-log", tags=["LMS Audit Log"])


@router.get("", response_model=AuditPageOut)
def list_entries(
    q: str | None = Query(None, max_length=100),
    entity_type: str | None = Query(None, alias="entityType", max_length=40),
    date_from: date | None = Query(None, alias="dateFrom"),
    date_to: date | None = Query(None, alias="dateTo"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("settings.manage")),
):
    return service.page(ctx, q=q, entity_type=entity_type, date_from=date_from, date_to=date_to, p=p)


@router.get("/export")
def export_entries(
    request: Request,
    fmt: Literal["xlsx", "csv"] = Query("xlsx", alias="format"),
    q: str | None = Query(None, max_length=100),
    entity_type: str | None = Query(None, alias="entityType", max_length=40),
    date_from: date | None = Query(None, alias="dateFrom"),
    date_to: date | None = Query(None, alias="dateTo"),
    ctx: AuthContext = Depends(require_privilege("settings.manage")),
):
    return service.export(ctx, request, fmt, q=q, entity_type=entity_type, date_from=date_from, date_to=date_to)
