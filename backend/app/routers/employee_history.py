"""Employee Training History (FR-04): every employee's learning record over their tenure - view, track, retrieve and
export (report.employee_history.view); and each employee's own record, My Training History (learning.view). The fixed
paths come before /{user_id}, which would otherwise take them."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request

from ..schemas.common import DateRange, PageParams, date_range
from ..schemas.reports import EmployeeHistoryFilters, EmployeeHistoryOut, EmployeeHistoryPage, EmployeeState
from ..core.security import AuthContext, require_privilege
from ..services import employee_history as service

VIEW = "report.employee_history.view"

router = APIRouter(prefix="/reports/employee-history", tags=["LMS Reports"])
# The signed-in employee's own record (My Training History): never anyone else's, so no id is taken from the request.
self_router = APIRouter(prefix="/my/training-history", tags=["LMS Self service"])



class EmployeeFilters:
    def __init__(
        self,
        q: str | None = Query(None, max_length=100),
        department: str | None = Query(None, max_length=120),
        location: str | None = Query(None, max_length=120),
        state: EmployeeState = Query("all"),
    ):
        self.kwargs = dict(q=q, department=department, location=location, state=state)


@router.get("", response_model=EmployeeHistoryPage)
def employees(
    f: EmployeeFilters = Depends(), rng: DateRange = Depends(date_range), p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege(VIEW)),
):
    """Employees with the totals of their trainings in the period, and the totals over every employee the filters match."""
    return service.list_employees(ctx, rng, f.kwargs, p)


@router.get("/filters", response_model=EmployeeHistoryFilters)
def filters(ctx: AuthContext = Depends(require_privilege(VIEW))):
    return service.filter_options(ctx)


@router.get("/export")
def export_list(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("xlsx", alias="format"), f: EmployeeFilters = Depends(),
    rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege(VIEW, "report.export")),
):
    return service.export_list(ctx, request, fmt, rng, f.kwargs)


@router.get("/{user_id}", response_model=EmployeeHistoryOut)
def employee_record(user_id: int, rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege(VIEW))):
    """One employee's complete record: profile, figures, every training and its outcome, policy acknowledgements."""
    return service.employee_record(ctx, user_id, rng)


@router.get("/{user_id}/export")
def export_employee(
    user_id: int, request: Request, fmt: Literal["csv", "xlsx"] = Query("xlsx", alias="format"),
    rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege(VIEW, "report.export")),
):
    return service.export_employee(ctx, request, user_id, fmt, rng)


@self_router.get("", response_model=EmployeeHistoryOut)
def my_record(rng: DateRange = Depends(date_range), ctx: AuthContext = Depends(require_privilege("training_history.view"))):
    """The signed-in employee's own training history, in the same shape as an employee's record in the report."""
    return service.my_record(ctx, rng)


@self_router.get("/export")
def export_my_record(
    request: Request, fmt: Literal["csv", "xlsx"] = Query("xlsx", alias="format"), rng: DateRange = Depends(date_range),
    ctx: AuthContext = Depends(require_privilege("training_history.view")),
):
    return service.export_my_record(ctx, request, fmt, rng)
