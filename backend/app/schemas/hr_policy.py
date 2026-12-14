"""General Policy Documents request and response models (camelCase on the wire). Storage paths are never exposed."""
from __future__ import annotations

from datetime import date

from pydantic import Field

from ..core.enums import HrPolicyAction, HrPolicyStatus
from .common import CamelModel, UtcDateTime


# ------------------------------------------------------------------------------------------------ requests
class PolicyUpdateIn(CamelModel):
    policy_name: str = Field(default="", max_length=200)
    category: str | None = Field(default=None, max_length=100)
    department: str | None = Field(default=None, max_length=150)
    location: str | None = Field(default=None, max_length=150)
    description: str | None = Field(default=None, max_length=10000)
    is_mandatory: bool = False


class RejectIn(CamelModel):
    comment: str = Field(default="", max_length=2000)


class AcknowledgeIn(CamelModel):
    confirm: bool = False


class VideoProgressIn(CamelModel):
    position: float = Field(ge=0, le=86400, allow_inf_nan=False)  # seconds
    watched: bool = False  # the video has played to its end


# ------------------------------------------------------------------------------------------------ admin
class AdminPolicyRow(CamelModel):
    """A policy with its LATEST version (the status shown and filtered on the admin list)."""
    id: int
    policy_number: str
    policy_name: str
    category: str | None
    department: str | None
    location: str | None
    is_mandatory: bool
    is_active: bool
    version_id: int | None
    version_number: str | None
    status: HrPolicyStatus | None
    effective_date: date | None
    file_name: str | None
    video_name: str | None
    video_url: str | None
    has_content: bool  # written (hybrid) content; its text is read from the policy, not sent with every row


class PolicyFiltersOut(CamelModel):
    locations: list[str]
    departments: list[str]  # every department, offered when the policy is for all locations
    departments_by_location: dict[str, list[str]]  # keyed by an entry of `locations`


class HistoryOut(CamelModel):
    action: HrPolicyAction
    actor_name: str | None
    at: UtcDateTime
    old_status: str | None
    new_status: str | None
    comment: str | None


class VersionOut(CamelModel):
    id: int
    version_number: str
    status: HrPolicyStatus
    author: str | None
    effective_date: date | None
    expiry_date: date | None
    file_name: str | None
    file_size_bytes: int | None
    video_name: str | None
    video_size_bytes: int | None
    video_url: str | None
    content: str | None
    uploaded_at: UtcDateTime
    approval_date: UtcDateTime | None
    publish_date: UtcDateTime | None
    rejection_reason: str | None
    history: list[HistoryOut]


class PolicyDetailOut(CamelModel):
    id: int
    policy_number: str
    policy_name: str
    category: str | None
    department: str | None
    location: str | None
    description: str | None
    is_mandatory: bool
    is_active: bool
    current_version_id: int | None
    published_version_id: int | None
    versions: list[VersionOut]  # newest first


# ------------------------------------------------------------------------------------------------ acknowledgement
class MyPolicyRow(CamelModel):
    policy_id: int
    policy_number: str
    policy_name: str
    category: str | None
    is_mandatory: bool
    version_id: int
    version_number: str
    effective_date: date | None
    viewed_at: UtcDateTime | None
    acknowledged_at: UtcDateTime | None


class PolicyViewOut(CamelModel):
    version_id: int
    version_number: str
    policy_number: str
    policy_name: str
    is_mandatory: bool
    file_name: str | None  # the document, if the version has one
    video_name: str | None  # the video file, if the version has one
    video_url: str | None  # or a link to the video
    content: str | None  # written (hybrid) content, HTML
    video_position: float  # where the video resumes (where it was stopped), in seconds
    video_watched: bool  # it has been watched to the end once
    viewed_at: UtcDateTime | None
    acknowledged_at: UtcDateTime | None


# ------------------------------------------------------------------------------------------------ dashboard
class DashboardOut(CamelModel):
    total_published: int
    mandatory_published: int
    pending_review: int
    total_acknowledgements: int


class PolicyOptionOut(CamelModel):
    policy_id: int
    policy_name: str
    version_id: int | None  # the published version; null only when unpublished policies were asked for
    version_number: str | None


class EmployeeStatusRow(CamelModel):
    policy_id: int
    policy_name: str
    version_id: int
    version_number: str
    total_employees: int
    viewed_count: int
    acknowledged_count: int
    pending_count: int
    pct_completed: float


class ViewedEmployeeRow(CamelModel):
    user_id: int
    employee_code: str | None
    name: str
    location: str | None
    department: str | None
    viewed_at: UtcDateTime
    acknowledged_at: UtcDateTime | None


class PendingEmployeeRow(CamelModel):
    user_id: int
    employee_code: str | None
    name: str
    location: str | None
    department: str | None
    email: str | None
    days_pending: int | None


class DepartmentComplianceRow(CamelModel):
    department: str
    total_employees: int
    viewed: int
    acknowledged: int
    pending: int


class VersionHistoryRow(CamelModel):
    version_id: int
    policy_name: str
    version_number: str
    status: HrPolicyStatus
    uploaded_by: str | None
    uploaded_at: UtcDateTime
    approval_date: UtcDateTime | None
    publish_date: UtcDateTime | None
