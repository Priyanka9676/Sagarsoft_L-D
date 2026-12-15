"""General Policy Dashboard reports as an Excel / CSV file: the same rows, in the same order, as the report on screen,
all of them (not one page). Written to the audit log like every other report export."""
from __future__ import annotations

from fastapi import HTTPException, Request, Response, status

from ..core.security import AuthContext
from ..core.utils import fmt_datetime, to_local
from ..repositories import hr_policy as repo
from ..schemas.common import PageParams
from . import hr_policy_reports as reports, report_exports as exports

EXPORT_ROW_CAP = 50_000

STATUS_LABELS = {
    "draft": "Draft", "pending_review": "Pending Review", "approved": "Approved", "published": "Published", "archived": "Archived",
}
REPORTS = ("employee-status", "viewed", "pending", "departments", "version-history")


def _all_rows() -> PageParams:
    """The first page, as large as an export may be."""
    p = PageParams(page=1, page_size=15)
    p.page_size = EXPORT_ROW_CAP
    return p


def _day(dt) -> str:
    return to_local(dt).strftime("%d %b %Y") if dt else ""


def _time(dt) -> str:
    return fmt_datetime(dt) if dt else ""


def _blank(v):
    return "" if v is None else v


def _version_line(ctx: AuthContext, version_id: int) -> str:
    found = repo.version_with_policy(ctx.db, version_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Policy version not found")
    version, policy = found
    return f"Policy: {policy.policy_name} (v{version.version_number})"


def policy_report(ctx: AuthContext, request: Request, report: str, fmt: str, *, version_id: int | None, policy_id: int | None) -> Response:
    p = _all_rows()
    needs_version = report in ("viewed", "pending", "departments")
    if needs_version and version_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "versionId is required for this report")

    if report == "employee-status":
        name, columns, lines = "Policy-Wise Employee Status", [
            ("Policy Name", "policyName"), ("Version", "version"), ("Total Employees", "totalEmployees"), ("Viewed", "viewedCount"),
            ("Acknowledged", "acknowledgedCount"), ("Pending", "pendingCount"), ("% Completed", "pctCompleted"),
        ], []
        items = [
            {**r.model_dump(by_alias=True), "version": f"v{r.version_number}"} for r in reports.employee_status(ctx, p)["items"]
        ]
        widths = [40, 10, 18, 12, 16, 12, 14]
    elif report == "viewed":
        name, lines = "Viewed Employees", [_version_line(ctx, version_id)]
        columns = [
            ("Employee ID", "employeeCode"), ("Employee Name", "name"), ("Location", "location"), ("Department", "department"),
            ("Viewed Date", "viewedAt"), ("Acknowledged Date", "acknowledgedAt"),
        ]
        items = [
            {**{k: _blank(v) for k, v in r.model_dump(by_alias=True).items()}, "viewedAt": _time(r.viewed_at), "acknowledgedAt": _time(r.acknowledged_at)}
            for r in reports.viewed(ctx, version_id, p)["items"]
        ]
        widths = [16, 30, 20, 22, 20, 22]
    elif report == "pending":
        name, lines = "Pending Employees", [_version_line(ctx, version_id)]
        columns = [
            ("Employee ID", "employeeCode"), ("Employee Name", "name"), ("Location", "location"), ("Department", "department"),
            ("Email", "email"), ("Days Pending", "daysPending"),
        ]
        items = [{k: _blank(v) for k, v in r.model_dump(by_alias=True).items()} for r in reports.pending(ctx, version_id, p)["items"]]
        widths = [16, 30, 20, 22, 32, 14]
    elif report == "departments":
        name, lines = "Department-Wise Compliance", [_version_line(ctx, version_id)]
        columns = [
            ("Department", "department"), ("Total Employees", "totalEmployees"), ("Viewed", "viewed"),
            ("Acknowledged", "acknowledged"), ("Pending", "pending"),
        ]
        items = [r.model_dump(by_alias=True) for r in reports.department_compliance(ctx, version_id, p)["items"]]
        widths = [30, 18, 12, 16, 12]
    else:  # version-history
        name = "Policy Version History"
        lines = []
        if policy_id is not None:
            chosen = repo.policy(ctx.db, policy_id)
            if chosen is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Policy not found")
            lines.append(f"Policy: {chosen.policy_name}")
        columns = [
            ("Policy Name", "policyName"), ("Version", "version"), ("Status", "status"), ("Uploaded By", "uploadedBy"),
            ("Uploaded Date", "uploadedAt"), ("Approval Date", "approvalDate"), ("Published Date", "publishDate"),
        ]
        items = [
            {
                "policyName": r.policy_name, "version": f"v{r.version_number}", "status": STATUS_LABELS.get(r.status.value, r.status.value),
                "uploadedBy": _blank(r.uploaded_by), "uploadedAt": _day(r.uploaded_at), "approvalDate": _day(r.approval_date),
                "publishDate": _day(r.publish_date),
            }
            for r in reports.version_history(ctx, policy_id, p)["items"]
        ]
        widths = [40, 10, 16, 24, 18, 18, 18]

    exports.audit_export(ctx, request, f"policy-{report}", len(items))
    return exports.report_table(
        fmt, exports.export_filename(name), columns, items, titles=exports.export_titles(ctx, name, *lines), widths=widths,
    )
