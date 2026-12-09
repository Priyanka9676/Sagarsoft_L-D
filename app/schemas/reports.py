from datetime import date
from typing import Literal

from pydantic import Field

from .common import CamelModel, UtcDateTime


class ReminderIn(CamelModel):
    """Either a course / batch scope, or the scope of a training-participation drill-down (`dim` + optional `key`
    + the enrolment date range) - the pending learners of that group / category cell."""
    course_id: int | None = None
    batch_id: str | None = None
    dim: Literal["category", "department", "location"] | None = None
    key: str | None = Field(None, max_length=200)
    date_from: date | None = None
    date_to: date | None = None


class ReminderOut(CamelModel):
    queued: int


# ------------------------------------------------------------------------------------- employee training history
EmployeeState = Literal["active", "inactive", "all"]


class EmployeeHistoryRow(CamelModel):
    """One employee in the Employee Training History list, with the totals of their trainings in the period."""
    user_id: int
    employee_code: str | None = None
    name: str
    email: str | None = None
    department: str | None = None
    location: str | None = None
    designation: str | None = None
    is_active: bool
    trainings: int
    completed: int
    in_progress: int
    completion_rate: float
    training_hours: float
    certificates: int
    last_completed_at: UtcDateTime | None = None


class EmployeeHistorySummary(CamelModel):
    """The list's cards, over every employee the filters match (not only the page)."""
    employees: int
    with_training: int
    trainings: int
    completed: int
    training_hours: float
    certificates: int


class EmployeeHistoryPage(CamelModel):
    items: list[EmployeeHistoryRow]
    total: int
    page: int
    page_size: int
    summary: EmployeeHistorySummary


class EmployeeHistoryFilters(CamelModel):
    """The list's drop-downs: every location and department among the organisation's employees."""
    locations: list[str]
    departments: list[str]


class EmployeeProfile(CamelModel):
    user_id: int
    employee_code: str | None = None
    name: str
    email: str | None = None
    mobile_number: str | None = None
    department: str | None = None
    location: str | None = None
    designation: str | None = None
    role: str | None = None
    reporting_to: str | None = None
    is_active: bool
    joined_at: UtcDateTime | None = None
    last_login: UtcDateTime | None = None


class EmployeeTraining(CamelModel):
    """One course the employee was enrolled in, with its outcome."""
    enrollment_id: int
    course_id: int
    course_code: str | None = None
    course_name: str
    category: str | None = None
    batch_name: str | None = None
    status: str
    status_label: str
    progress_pct: int
    score: float | None = None
    attempt_count: int
    has_score_report: bool
    training_hours: float | None = None
    enrolled_at: UtcDateTime | None = None
    started_at: UtcDateTime | None = None
    completed_at: UtcDateTime | None = None
    due_date: date | None = None
    is_overdue: bool
    certificate_id: int | None = None
    certificate_number: str | None = None
    certificate_issued_at: UtcDateTime | None = None
    certificate_valid_until: date | None = None
    certificate_expired: bool = False


class EmployeePolicy(CamelModel):
    """A published policy that applies to the employee, and when they read and acknowledged it."""
    policy_number: str
    policy_name: str
    category: str | None = None
    is_mandatory: bool
    version_number: str
    effective_date: date | None = None
    viewed_at: UtcDateTime | None = None
    acknowledged_at: UtcDateTime | None = None


class EmployeeRecordSummary(CamelModel):
    """The figures of one employee's record (the cards on top of it and the footer of its export)."""
    trainings: int
    completed: int
    in_progress: int
    not_started: int
    overdue: int
    completion_rate: float
    training_hours: float
    average_score: float | None = None
    certificates: int
    valid_certificates: int
    policies: int
    policies_acknowledged: int


class EmployeeHistoryOut(CamelModel):
    """One employee's complete learning record. `policies` is None while the organisation has no Policy Documents."""
    employee: EmployeeProfile
    summary: EmployeeRecordSummary
    trainings: list[EmployeeTraining]
    policies: list[EmployeePolicy] | None = None
