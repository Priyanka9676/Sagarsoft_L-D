"""Reports (+ CSV/XLSX export) and training reminders. Every report is filtered before aggregation."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request

from ..core.enums import EnrollmentStatus
from ..schemas.common import DateRange, PageParams, date_range
from ..schemas.reports import ReminderIn, ReminderOut
from ..core.security import AuthContext, require_privilege
from ..services import report_exports as service

router = APIRouter(prefix="/reports", tags=["LMS Reports"])


_SEVERAL = "Comma-separated; any of them matches"


class CompletionFilters:
    def __init__(
        self,
        q: str | None = Query(None, max_length=100),
        course_id: str | None = Query(None, alias="courseId", max_length=2000, description=_SEVERAL),
        batch_id: str | None = Query(None, alias="batchId", max_length=4000, description=_SEVERAL),
        department: str | None = Query(None, max_length=2000, description=_SEVERAL),
        org: str | None = Query(None, max_length=100, description=_SEVERAL),
        band: str | None = Query(None, max_length=300, description=_SEVERAL),
        grade: str | None = Query(None, max_length=300, description=_SEVERAL),
        status: EnrollmentStatus | None = None,
    ):
        # the comma-separated values are split and validated by the service
        self.kwargs = dict(
            q=q, course_id=course_id, batch_id=batch_id, department=department, org=org, band=band, grade=grade, status=status,
        )


@router.get("/completion")
def completion(
    f: CompletionFilters = Depends(), rng: DateRange = Depends(date_range), p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("report.completion.view")),
):
    return service.completion(ctx, rng, f.kwargs, p)


@router.get("/completion/export")
def completion_export(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("csv", alias="format"), f: CompletionFilters = Depends(),
    rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("report.completion.view", "report.export")),
):
    return service.completion_export(ctx, request, fmt, rng, f.kwargs)


@router.get("/completion/filters")
def completion_filters(ctx: AuthContext = Depends(require_privilege("report.completion.view"))):
    """The completion report's dropdown options (org / band / grade chart, departments, courses, batches)."""
    return service.completion_filters(ctx)


@router.get("/completion/enrollments/{enrollment_id}/score-report")
def score_report(
    enrollment_id: int,
    ctx: AuthContext = Depends(require_privilege("report.completion.view", "report.employee_history.view", any_of=True)),
):
    """Final-assessment attempts of one enrolment with every question reviewed (the "View Score" of the Learning Progress
    report and of an employee's training history)."""
    return service.score_report(ctx, enrollment_id)


@router.get("/group-training")
def group_training(rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege("report.group_training.view"))):
    return service.group_training(ctx, rng)


@router.get("/group-training/export")
def group_training_export(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("csv", alias="format"), rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("report.group_training.view", "report.export")),
):
    return service.group_training_export(ctx, request, fmt, rng)


@router.get("/category-participation")
def category_participation(rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege("report.category.view"))):
    return service.category_participation(ctx, rng)


@router.get("/category-participation/export")
def category_export(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("csv", alias="format"), rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("report.category.view", "report.export")),
):
    return service.category_export(ctx, request, fmt, rng)


@router.get("/training-participation")
def training_participation(
    dim: Literal["category", "department", "location"] = "category", key: str | None = Query(None, max_length=200),
    view: Literal["completed", "pending"] = "pending", rng: DateRange = Depends(date_range), p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("report.group_training.view", "report.category.view", any_of=True)),
):
    """The enrolments behind a cell of the group / category report: completed or pending, by location / category /
    department."""
    return service.participation(ctx, dim, key, view, rng, p)


@router.get("/feedback")
def feedback(
    course_id: int | None = Query(None, alias="courseId"), rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("report.feedback.view")),
):
    return service.feedback(ctx, rng, course_id)


@router.get("/feedback/export")
def feedback_export(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("csv", alias="format"),
    course_id: int | None = Query(None, alias="courseId"), rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("report.feedback.view", "report.export")),
):
    return service.feedback_export(ctx, request, fmt, rng, course_id)


@router.post("/reminders", response_model=ReminderOut)
def send_reminders(
    body: ReminderIn, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege("report.reminder.send"))
):
    return service.send_reminders(ctx, request, background, body)
