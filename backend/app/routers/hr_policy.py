"""General Policy Documents: admin and review workflow, acknowledgement, dashboard and reports. Every route needs a
signed-in user whose role may use it."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Request, UploadFile, status

from ..core.enums import HrPolicyStatus
from ..schemas.common import PageParams, Paged
from ..schemas.hr_policy import (
    AcknowledgeIn, AdminPolicyRow, DashboardOut, DepartmentComplianceRow, EmployeeStatusRow, MyPolicyRow,
    PendingEmployeeRow, PolicyDetailOut, PolicyFiltersOut, PolicyOptionOut, PolicyUpdateIn, PolicyViewOut, RejectIn,
    VersionHistoryRow, VideoProgressIn, ViewedEmployeeRow,
)
from ..core.enums import RoleCode
from ..core.security import AuthContext, require_privilege, require_any_privilege
from ..services import hr_policy as service, hr_policy_exports as exports, hr_policy_reports as reports

router = APIRouter(prefix="/hr-policies", tags=["LMS General Policy Documents"])

_acknowledger = require_privilege("policy.acknowledge")
_viewer = require_any_privilege("policy.admin", "policy.approve")  # whoever reviews has to see what they review
_manager = require_privilege("policy.admin")
_approver = require_privilege("policy.approve")
_dashboard = require_privilege("policy.dashboard.view")
_restorer = require_privilege("policy.admin", role=(RoleCode.ADMIN, RoleCode.SUPER_ADMIN))  # restoring a removed policy: administrators only


# ------------------------------------------------------------------------------------------------ admin
@router.get("/admin", response_model=Paged[AdminPolicyRow])
def admin_list(
    q: str | None = Query(None, max_length=200),
    category: str | None = Query(None, max_length=100),
    department: str | None = Query(None, max_length=150),
    location: str | None = Query(None, max_length=150),
    policy_status: HrPolicyStatus | None = Query(None, alias="status"),
    mandatory_only: bool = Query(False, alias="mandatoryOnly"),
    include_deleted: bool = Query(False, alias="includeDeleted"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(_viewer),
):
    return service.admin_list(
        ctx, p, q=q, category=category, department=department, location=location, policy_status=policy_status,
        mandatory_only=mandatory_only, include_deleted=include_deleted,
    )


@router.get("/admin/filters", response_model=PolicyFiltersOut)
def admin_filters(ctx: AuthContext = Depends(_viewer)):
    return service.filters(ctx)


@router.post("", status_code=status.HTTP_201_CREATED, response_model=PolicyDetailOut)
def create_policy(
    policy_number: str = Form("", alias="policyNumber", max_length=60),
    policy_name: str = Form("", alias="policyName", max_length=200),
    category: str | None = Form(None, max_length=100),
    department: str | None = Form(None, max_length=150),
    location: str | None = Form(None, max_length=150),
    description: str | None = Form(None, max_length=10000),
    is_mandatory: bool = Form(False, alias="isMandatory"),
    author: str | None = Form(None, max_length=150),
    effective_date: str | None = Form(None, alias="effectiveDate"),
    expiry_date: str | None = Form(None, alias="expiryDate"),
    document: UploadFile | None = File(None),
    video: UploadFile | None = File(None),
    video_url: str | None = Form(None, alias="videoUrl", max_length=600),
    content: str | None = Form(None, max_length=250000),
    ctx: AuthContext = Depends(_manager),
):
    return service.create(
        ctx, policy_number=policy_number, policy_name=policy_name, category=category, department=department,
        location=location, description=description, is_mandatory=is_mandatory, author=author,
        effective_date=effective_date, expiry_date=expiry_date, document=document, video=video,
        video_url=video_url, content=content,
    )


@router.post("/uploads/media", status_code=status.HTTP_201_CREATED)
def upload_media(kind: str = Query(...), file: UploadFile = File(...), ctx: AuthContext = Depends(_manager)):
    """A picture or video for the written content's editor; returns the stored file's name."""
    return service.upload_media(file, kind)


@router.post("/versions/{version_id}/submit", response_model=PolicyDetailOut)
def submit_version(version_id: int, ctx: AuthContext = Depends(_manager)):
    return service.submit(ctx, version_id)


@router.post("/versions/{version_id}/approve", response_model=PolicyDetailOut)
def approve_version(version_id: int, ctx: AuthContext = Depends(_approver)):
    return service.approve(ctx, version_id)


@router.post("/versions/{version_id}/reject", response_model=PolicyDetailOut)
def reject_version(version_id: int, body: RejectIn, ctx: AuthContext = Depends(_approver)):
    return service.reject(ctx, version_id, body.comment)


@router.post("/versions/{version_id}/publish", response_model=PolicyDetailOut)
def publish_version(version_id: int, ctx: AuthContext = Depends(_manager)):
    return service.publish(ctx, version_id)


@router.post("/versions/{version_id}/archive", response_model=PolicyDetailOut)
def archive_version(version_id: int, ctx: AuthContext = Depends(_manager)):
    return service.archive(ctx, version_id)


@router.get("/versions/{version_id}/file")
def version_file(
    version_id: int, download: bool = False, video: bool = False, ctx: AuthContext = Depends(_viewer)
):
    return service.admin_file(ctx, version_id, download=download, video=video)


# ------------------------------------------------------------------------------------------------ acknowledgement
@router.get("/my", response_model=Paged[MyPolicyRow])
def my_policies(q: str | None = Query(None, max_length=200), p: PageParams = Depends(), ctx: AuthContext = Depends(_acknowledger)):
    return service.my_policies(ctx, p, q=q)


@router.get("/my/pending", response_model=list[MyPolicyRow])
def my_pending(ctx: AuthContext = Depends(_acknowledger)):
    return service.my_pending(ctx)


@router.post("/view/{version_id}", response_model=PolicyViewOut)
def open_policy(version_id: int, ctx: AuthContext = Depends(_acknowledger)):
    return service.open_policy(ctx, version_id)


@router.get("/view/{version_id}/file")
def published_file(version_id: int, video: bool = False, ctx: AuthContext = Depends(_acknowledger)):
    return service.published_file(ctx, version_id, video=video)


@router.post("/view/{version_id}/video-progress", status_code=status.HTTP_204_NO_CONTENT)
def video_progress(version_id: int, body: VideoProgressIn, ctx: AuthContext = Depends(_acknowledger)):
    service.save_video_progress(ctx, version_id, body.position, body.watched)


@router.post("/view/{version_id}/acknowledge")
def acknowledge(version_id: int, body: AcknowledgeIn, request: Request, ctx: AuthContext = Depends(_acknowledger)):
    return service.acknowledge(ctx, request, version_id, body.confirm)


# ------------------------------------------------------------------------------------------------ dashboard and reports
@router.get("/dashboard", response_model=DashboardOut)
def dashboard(ctx: AuthContext = Depends(_dashboard)):
    return reports.dashboard(ctx)


@router.get("/dashboard/policies", response_model=list[PolicyOptionOut])
def dashboard_policies(
    include_unpublished: bool = Query(False, alias="includeUnpublished"), ctx: AuthContext = Depends(_dashboard)
):
    return reports.policy_options(ctx, include_unpublished=include_unpublished)


@router.get("/reports/employee-status", response_model=Paged[EmployeeStatusRow])
def employee_status(p: PageParams = Depends(), ctx: AuthContext = Depends(_dashboard)):
    return reports.employee_status(ctx, p)


@router.get("/reports/viewed", response_model=Paged[ViewedEmployeeRow])
def viewed_report(version_id: int = Query(..., alias="versionId"), p: PageParams = Depends(), ctx: AuthContext = Depends(_dashboard)):
    return reports.viewed(ctx, version_id, p)


@router.get("/reports/pending", response_model=Paged[PendingEmployeeRow])
def pending_report(version_id: int = Query(..., alias="versionId"), p: PageParams = Depends(), ctx: AuthContext = Depends(_dashboard)):
    return reports.pending(ctx, version_id, p)


@router.get("/reports/department-compliance", response_model=Paged[DepartmentComplianceRow])
def department_report(version_id: int = Query(..., alias="versionId"), p: PageParams = Depends(), ctx: AuthContext = Depends(_dashboard)):
    return reports.department_compliance(ctx, version_id, p)


@router.get("/reports/version-history", response_model=Paged[VersionHistoryRow])
def version_history_report(
    policy_id: int | None = Query(None, alias="policyId"), p: PageParams = Depends(), ctx: AuthContext = Depends(_dashboard)
):
    return reports.version_history(ctx, policy_id, p)


@router.get("/reports/{report}/export")
def export_report(
    report: Literal["employee-status", "viewed", "pending", "departments", "version-history"],
    request: Request,
    fmt: Literal["csv", "xlsx"] = Query("xlsx", alias="format"),
    version_id: int | None = Query(None, alias="versionId"),
    policy_id: int | None = Query(None, alias="policyId"),
    ctx: AuthContext = Depends(require_privilege("policy.dashboard.view", "report.export")),
):
    """Any of the five dashboard reports, every row, as an Excel (or CSV) file."""
    return exports.policy_report(ctx, request, report, fmt, version_id=version_id, policy_id=policy_id)


# ------------------------------------------------------------------------------------------------ one policy (declared
# last so that the fixed paths above are never read as a policy id)
@router.get("/{policy_id}", response_model=PolicyDetailOut)
def get_policy(policy_id: int, ctx: AuthContext = Depends(_viewer)):
    return service.detail(ctx, policy_id)


@router.put("/{policy_id}", response_model=PolicyDetailOut)
def update_policy(policy_id: int, body: PolicyUpdateIn, ctx: AuthContext = Depends(_manager)):
    return service.update(ctx, policy_id, body)


@router.delete("/{policy_id}", response_model=PolicyDetailOut)
def remove_policy(policy_id: int, ctx: AuthContext = Depends(_manager)):
    return service.set_removed(ctx, policy_id, removed=True)


@router.post("/{policy_id}/restore", response_model=PolicyDetailOut)
def restore_policy(policy_id: int, ctx: AuthContext = Depends(_restorer)):
    return service.set_removed(ctx, policy_id, removed=False)


@router.post("/{policy_id}/versions", status_code=status.HTTP_201_CREATED, response_model=PolicyDetailOut)
def upload_version(
    policy_id: int,
    author: str | None = Form(None, max_length=150),
    effective_date: str | None = Form(None, alias="effectiveDate"),
    expiry_date: str | None = Form(None, alias="expiryDate"),
    document: UploadFile | None = File(None),
    video: UploadFile | None = File(None),
    video_url: str | None = Form(None, alias="videoUrl", max_length=600),
    content: str | None = Form(None, max_length=250000),
    ctx: AuthContext = Depends(_manager),
):
    return service.new_version(
        ctx, policy_id, author=author, effective_date=effective_date, expiry_date=expiry_date, document=document,
        video=video, video_url=video_url,
        content=content,
    )
