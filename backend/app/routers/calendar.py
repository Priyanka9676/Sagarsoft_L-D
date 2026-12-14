"""/lms/calendar: a user's own calendar (`calendar.view`), and its events for instructors and administrators
(`calendar.manage`)."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from ..schemas.calendar import (
    CalendarEventCancel, CalendarEventIn, CalendarEventOut, CalendarEventSaved, CalendarEventsOut,
    CalendarEventUpdate,
)
from ..core.security import AuthContext, require_any_privilege, require_privilege
from ..services import calendar as service

MANAGE = service.MANAGE
_reader = require_any_privilege("calendar.view", MANAGE)

router = APIRouter(prefix="/calendar", tags=["LMS Calendar"])


@router.get("/events", response_model=CalendarEventsOut)
def list_events(
    start: datetime = Query(..., description="Start of the range (ISO 8601 with an offset, e.g. 2026-12-01T00:00:00Z)"),
    end: datetime = Query(..., description="End of the range, exclusive; 100 days after the start at the most"),
    scope: Literal["mine", "manage"] = Query("mine"),
    course_id: int | None = Query(None, alias="courseId"),
    batch_id: uuid.UUID | None = Query(None, alias="batchId"),
    include_cancelled: bool = Query(True, alias="includeCancelled"),
    ctx: AuthContext = Depends(_reader),
):
    """`mine`: the caller's own calendar (their courses' events and completion deadlines). `manage` (`calendar.manage`):
    every event of the organisation and one completion deadline per scheduled batch."""
    return service.list_events(
        ctx, start=start, end=end, scope=scope, course_id=course_id, batch_id=batch_id, include_cancelled=include_cancelled,
    )


@router.get("/events/{event_id}", response_model=CalendarEventOut)
def get_event(event_id: int, ctx: AuthContext = Depends(_reader)):
    return service.get_event(ctx, event_id)


@router.post("/events", response_model=CalendarEventSaved, status_code=status.HTTP_201_CREATED)
def create_event(
    body: CalendarEventIn, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Schedules it for the course's learners (or one batch's) and tells them."""
    return service.create(ctx, request, background, body)


@router.put("/events/{event_id}", response_model=CalendarEventSaved)
def update_event(
    event_id: int, body: CalendarEventUpdate, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Updates or reschedules it (a new start or end); its learners are told what changed."""
    return service.update(ctx, request, background, event_id, body)


@router.post("/events/{event_id}/cancel", response_model=CalendarEventSaved)
def cancel_event(
    event_id: int, body: CalendarEventCancel, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Cancels it; it stays on the calendars, marked as cancelled, and its learners are told."""
    return service.cancel(ctx, request, background, event_id, body)
