"""General Policy Documents dashboard and compliance reports (read only, tenant wide)."""
from __future__ import annotations

from fastapi import HTTPException, status

from ..core.utils import utcnow
from ..repositories import hr_policy as repo
from ..schemas.common import PageParams
from ..schemas.hr_policy import (
    DashboardOut, DepartmentComplianceRow, EmployeeStatusRow, PendingEmployeeRow, PolicyOptionOut,
    VersionHistoryRow, ViewedEmployeeRow,
)
from ..core.security import AuthContext
from . import pii
from .hr_policy import _paged


def dashboard(ctx: AuthContext) -> DashboardOut:
    return DashboardOut.model_validate(repo.dashboard_counts(ctx.db, ctx.tenant_id))


def policy_options(ctx: AuthContext, *, include_unpublished: bool) -> list[PolicyOptionOut]:
    found = repo.policy_options(ctx.db, ctx.tenant_id, include_unpublished=include_unpublished)
    return [PolicyOptionOut.model_validate(r) for r in found]


def employee_status(ctx: AuthContext, p: PageParams) -> dict:
    def build(r) -> EmployeeStatusRow:
        total, done = r.total_employees, r.acknowledged_count
        return EmployeeStatusRow(
            policy_id=r.policy_id, policy_name=r.policy_name, version_id=r.version_id,
            version_number=r.version_number, total_employees=total, viewed_count=r.viewed_count,
            acknowledged_count=done, pending_count=total - done,
            pct_completed=round(done / total * 100, 1) if total else 0,
        )

    return _paged(ctx.db, repo.employee_status_select(ctx.tenant_id), p, build)


def _version_report(ctx: AuthContext, version_id: int, stmt, p: PageParams, build) -> dict:
    """The statements filter on the tenant, so an unknown version just returns nothing; only then is it looked up, to
    answer 404 instead of an empty report."""
    out = _paged(ctx.db, stmt, p, build)
    if not out["items"] and repo.version(ctx.db, ctx.tenant_id, version_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Policy version not found")
    return out


def viewed(ctx: AuthContext, version_id: int, p: PageParams) -> dict:
    return _version_report(
        ctx, version_id, repo.viewed_select(ctx.tenant_id, version_id), p, ViewedEmployeeRow.model_validate
    )


def pending(ctx: AuthContext, version_id: int, p: PageParams) -> dict:
    today = utcnow().date()

    def build(r) -> PendingEmployeeRow:
        return PendingEmployeeRow(
            user_id=r.user_id, employee_code=r.employee_code, name=r.name, location=r.location,
            department=r.department, email=pii.decrypt_email(r.email_enc),
            days_pending=(today - r.publish_date.date()).days if r.publish_date else None,
        )

    return _version_report(ctx, version_id, repo.pending_select(ctx.tenant_id, version_id), p, build)


def department_compliance(ctx: AuthContext, version_id: int, p: PageParams) -> dict:
    def build(r) -> DepartmentComplianceRow:
        return DepartmentComplianceRow(
            department=r.department, total_employees=r.total_employees, viewed=r.viewed, acknowledged=r.acknowledged,
            pending=r.total_employees - r.acknowledged,
        )

    return _version_report(
        ctx, version_id, repo.department_compliance_select(ctx.tenant_id, version_id), p, build
    )


def version_history(ctx: AuthContext, policy_id: int | None, p: PageParams) -> dict:
    return _paged(
        ctx.db, repo.version_history_select(ctx.tenant_id, policy_id), p, VersionHistoryRow.model_validate
    )
