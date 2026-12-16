"""Employee Training History: a central record of every employee's learning over their tenure, to view, track, retrieve
and export for monitoring, compliance, competency development and audit. Queries live in repositories/employee_history.py.

Authorised users (privilege report.employee_history.view) see every employee of the organisation, former ones included;
exports also need report.export and are written to the audit log with the employee they were about.
"""
from __future__ import annotations

from datetime import date, datetime

from fastapi import HTTPException, Request, Response, status

from ..core.utils import fmt_datetime, utcnow
from ..repositories import employee_history as repo, hr_policy as policy_repo
from ..schemas.common import DateRange, PageParams
from ..schemas.reports import (
    EmployeeHistoryFilters, EmployeeHistoryOut, EmployeeHistoryPage, EmployeeHistoryRow, EmployeeHistorySummary,
    EmployeePolicy, EmployeeProfile, EmployeeRecordSummary, EmployeeTraining,
)
from ..core.security import AuthContext
from . import departments
from .report_exports import audit_export, export_filename, export_titles, period_line, render_grid, report_table
from .reports import EXPORT_ROW_CAP, status_label

REPORT = "Employee Training History"
STATES = {"active": "Active employees", "inactive": "Inactive employees", "all": "All employees"}

LIST_COLUMNS = [
    ("Employee Code", "employeeCode"), ("Employee", "name"), ("Email", "email"), ("Department", "department"),
    ("Location", "location"), ("Designation", "designation"), ("Status", "statusText"), ("Trainings", "trainings"),
    ("Completed", "completed"), ("In Progress", "inProgress"), ("Completion %", "completionRate"),
    ("Training Hours", "trainingHours"), ("Certificates", "certificates"), ("Last Completed", "lastCompleted"),
]
TRAINING_HEADER = [
    "Course", "Course Code", "Category", "Batch", "Enrolled On", "Started On", "Completed On", "Due Date", "Status",
    "Progress %", "Score %", "Training Hours", "Certificate No", "Certificate Valid Until",
]


def _rate(part: int, whole: int) -> float:
    return round(part / whole * 100, 2) if whole else 0


def _hours(value) -> float:
    return round(float(value or 0), 1)


def _day(value: date | datetime | None) -> str:
    """A date for an export cell: "05 Dec 2026" (a time stamp in the display time zone, with its time)."""
    if value is None:
        return ""
    return fmt_datetime(value) if isinstance(value, datetime) else f"{value:%d %b %Y}"


# ----------------------------------------------------------------------------------------------------- the list
def _list_rows(ctx: AuthContext, rng: DateRange, filters: dict, *, offset: int | None, limit: int | None) -> list[EmployeeHistoryRow]:
    return [
        EmployeeHistoryRow(
            user_id=r.user_id, employee_code=r.employee_code, name=r.name, email=r.email, department=r.department,
            location=r.location, designation=r.designation, is_active=r.is_active, trainings=r.trainings,
            completed=r.completed, in_progress=r.in_progress, completion_rate=_rate(r.completed, r.trainings),
            training_hours=_hours(r.hours), certificates=r.certificates, last_completed_at=r.last_completed_at,
        )
        for r in repo.employee_rows(ctx.db, rng, offset=offset, limit=limit, **filters)
    ]


def list_employees(ctx: AuthContext, rng: DateRange, filters: dict, p: PageParams) -> EmployeeHistoryPage:
    filters = {**filters, "team": ctx.team_of}
    items = _list_rows(ctx, rng, filters, offset=p.offset, limit=p.page_size)
    employees, with_training, trainings, completed, hours, certificates = repo.employee_totals(ctx.db, rng, **filters)
    return EmployeeHistoryPage(
        items=items, total=employees, page=p.page, page_size=p.page_size,
        summary=EmployeeHistorySummary(
            employees=employees, with_training=with_training, trainings=int(trainings), completed=int(completed),
            training_hours=_hours(hours), certificates=int(certificates),
        ),
    )


def filter_options(ctx: AuthContext) -> EmployeeHistoryFilters:
    return EmployeeHistoryFilters(
        locations=repo.employee_locations(ctx.db, ctx.team_of), departments=departments.list_names(ctx)
    )


def export_list(ctx: AuthContext, request: Request, fmt: str, rng: DateRange, filters: dict) -> Response:
    filters = {**filters, "team": ctx.team_of}
    rows = [
        {
            **r.model_dump(by_alias=True), "statusText": "Active" if r.is_active else "Inactive",
            "lastCompleted": _day(r.last_completed_at),
        }
        for r in _list_rows(ctx, rng, filters, offset=None, limit=EXPORT_ROW_CAP)
    ]
    audit_export(ctx, request, "employee-history", len(rows))
    titles = export_titles(ctx, REPORT, STATES[filters["state"]], period_line(rng))
    return report_table(
        fmt, export_filename(REPORT, rng), LIST_COLUMNS, rows, titles=titles,
        widths=[16, 26, 30, 18, 18, 20, 10, 11, 11, 12, 13, 15, 13, 20],
    )


# ------------------------------------------------------------------------------------------- one employee
def _training(r, today: date) -> EmployeeTraining:
    state = r.status.value
    attempts = int(r.attempt_count or 0)
    done = state == "completed"
    return EmployeeTraining(
        enrollment_id=r.enrollment_id, course_id=r.course_id, course_code=r.course_code, course_name=r.course_name,
        category=r.category, batch_name=r.batch_name, status=state, status_label=status_label(state, attempts),
        # a completed enrolment is 100% by definition (progress can lag behind status on older records)
        progress_pct=100 if done else r.progress_pct,
        score=float(r.quiz_score) if r.quiz_score is not None else None, attempt_count=attempts,
        has_score_report=attempts > 0,
        training_hours=float(r.duration_hours) if r.duration_hours is not None else None,
        enrolled_at=r.created_at, started_at=r.started_at, completed_at=r.completed_at, due_date=r.due_date,
        is_overdue=not done and r.due_date is not None and r.due_date < today,
        certificate_id=r.certificate_id, certificate_number=r.certificate_number,
        certificate_issued_at=r.certificate_issued_at, certificate_valid_until=r.certificate_valid_until,
        certificate_expired=r.certificate_valid_until is not None and r.certificate_valid_until < today,
    )


def _summary(trainings: list[EmployeeTraining], policies: list[EmployeePolicy] | None) -> EmployeeRecordSummary:
    completed = [t for t in trainings if t.status == "completed"]
    scores = [t.score for t in completed if t.score is not None]
    certificates = [t for t in trainings if t.certificate_id is not None]
    return EmployeeRecordSummary(
        trainings=len(trainings), completed=len(completed),
        in_progress=sum(1 for t in trainings if t.status == "in_progress"),
        not_started=sum(1 for t in trainings if t.status == "enrolled"),
        overdue=sum(1 for t in trainings if t.is_overdue),
        completion_rate=_rate(len(completed), len(trainings)),
        training_hours=_hours(sum(t.training_hours or 0 for t in completed)),
        average_score=round(sum(scores) / len(scores), 2) if scores else None,
        certificates=len(certificates), valid_certificates=sum(1 for t in certificates if not t.certificate_expired),
        policies=len(policies or []), policies_acknowledged=sum(1 for p in policies or [] if p.acknowledged_at is not None),
    )


def _policies(ctx: AuthContext, user) -> list[EmployeePolicy]:
    """The published policies that apply to the employee and their acknowledgements."""
    rows = policy_repo.rows(ctx.db, policy_repo.my_policies_select(user))
    return [
        EmployeePolicy(
            policy_number=r.policy_number, policy_name=r.policy_name, category=r.category, is_mandatory=r.is_mandatory,
            version_number=r.version_number, effective_date=r.effective_date, viewed_at=r.viewed_at,
            acknowledged_at=r.acknowledged_at,
        )
        for r in rows
    ]


def employee_record(ctx: AuthContext, user_id: int, rng: DateRange) -> EmployeeHistoryOut:
    found = repo.profile(ctx.db, user_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    user, role, manager = found
    # anyone may read their own record; someone else's only inside the caller's team
    if ctx.team_of is not None and user.id != ctx.user_id and user.manager_user_id != ctx.team_of:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found")
    today = utcnow().date()
    trainings = [_training(r, today) for r in repo.trainings(ctx.db, user_id, rng)]
    policies = _policies(ctx, user)
    return EmployeeHistoryOut(
        employee=EmployeeProfile(
            user_id=user.id, employee_code=user.employee_code, name=user.name, email=user.email,
            mobile_number=user.mobile_number, department=user.department, location=user.location,
            designation=user.designation, role=role, reporting_to=manager, is_active=user.is_active,
            joined_at=user.created_at, last_login=user.last_login,
        ),
        summary=_summary(trainings, policies), trainings=trainings, policies=policies,
    )


def export_employee(ctx: AuthContext, request: Request, user_id: int, fmt: str, rng: DateRange) -> Response:
    """The employee's record as one file: who they are, every training, then the figures (and policy acknowledgements)."""
    rec = employee_record(ctx, user_id, rng)
    e, s = rec.employee, rec.summary
    who = [
        f"Employee: {e.name}", f"Employee Code: {e.employee_code or ''}", f"Email: {e.email or ''}",
        f"Department: {e.department or ''}", f"Location: {e.location or ''}", f"Designation: {e.designation or ''}",
        f"Status: {'Active' if e.is_active else 'Inactive'}", period_line(rng),
    ]
    titles = export_titles(ctx, REPORT, *who)
    grid: list[list] = [*[[t] for t in titles], [], TRAINING_HEADER]
    header_row = len(grid) - 1
    for t in rec.trainings:
        grid.append([
            t.course_name, t.course_code or "", t.category or "", t.batch_name or "", _day(t.enrolled_at), _day(t.started_at),
            _day(t.completed_at), _day(t.due_date), t.status_label + (" - overdue" if t.is_overdue else ""), t.progress_pct,
            t.score if t.score is not None else "", t.training_hours if t.training_hours is not None else "",
            t.certificate_number or "",
            (_day(t.certificate_valid_until) + (" (expired)" if t.certificate_expired else "")) if t.certificate_valid_until else "",
        ])
    footer: list[list] = [
        ["Summary"], ["Trainings", s.trainings], ["Completed", s.completed], ["In Progress", s.in_progress],
        ["Not Started", s.not_started], ["Overdue", s.overdue], ["Completion Rate %", s.completion_rate],
        ["Training Hours Completed", s.training_hours],
        ["Average Score %", s.average_score if s.average_score is not None else ""],
        ["Certificates", s.certificates], ["Valid Certificates", s.valid_certificates],
    ]
    if rec.policies is not None:
        footer += [
            [], [f"Policy Acknowledgements ({s.policies_acknowledged} of {s.policies})"],
            ["Policy", "Policy No", "Version", "Mandatory", "Viewed On", "Acknowledged On"],
            *[[
                p.policy_name, p.policy_number, p.version_number, "Yes" if p.is_mandatory else "No", _day(p.viewed_at),
                _day(p.acknowledged_at) or "Pending",
            ] for p in rec.policies],
        ]
    audit_export(ctx, request, "employee-history", len(rec.trainings), userId=e.user_id, employeeCode=e.employee_code)
    return render_grid(
        fmt, export_filename(f"{REPORT} {e.employee_code or e.name}", rng), grid, header_rows=[header_row], title=True,
        table=True, footer=footer, widths=[34, 14, 20, 20, 20, 20, 20, 14, 22, 11, 10, 14, 24, 22],
    )


# ------------------------------------------------------------------------------------- the employee's own record
def my_record(ctx: AuthContext, rng: DateRange) -> EmployeeHistoryOut:
    """My Training History: the record of the signed-in employee only (the id is never taken from the request)."""
    return employee_record(ctx, ctx.user_id, rng)


def export_my_record(ctx: AuthContext, request: Request, fmt: str, rng: DateRange) -> Response:
    """The employee's own record as a file; it needs no report privilege, and is audited like any record export."""
    return export_employee(ctx, request, ctx.user_id, fmt, rng)
