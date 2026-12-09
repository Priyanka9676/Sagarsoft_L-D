"""The calendar: training sessions, live classes, examinations, assignment deadlines and course completion deadlines.

Two views of the same data:

* `mine` (every signed-in user): the events of the courses they are enrolled in - a batch's own events, and the
  course-wide ones while their batch runs - plus the completion deadline of each course they have not finished.
* `manage` (`calendar.manage`): every event of the organisation, and one completion deadline per scheduled batch.

Instructors and administrators (`calendar.manage`) create, update, reschedule and cancel events for the organisation's
courses and their batches. The learners' calendars are read from the events, so a change shows at once; each change is
also sent to the learners it concerns as a notification whose times are written in that learner's own time zone.
Course completion deadlines are not stored: they are each batch's due date (else its end date), read-only here.
"""
from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import BackgroundTasks, HTTPException, Request, status

from ..core.utils import to_local, utcnow
from ..core.enums import (
    DEADLINE_EVENT_TYPES, BatchStatus, CalendarEventStatus, CalendarEventType, EnrollmentStatus, NotificationEvent,
)
from ..models import CalendarEvent
from ..repositories import batches as batch_repo, calendar as repo, users as user_repo
from ..repositories.scope import assigned_course
from ..schemas.calendar import (
    CalendarEventCancel, CalendarEventIn, CalendarEventOut, CalendarEventSaved, CalendarEventsOut,
    CalendarEventUpdate,
)
from ..core.security import AuthContext
from . import audit, time_zones
from .notifications import events as notification_events

ENTITY = "calendar_event"
MANAGE = "calendar.manage"
MAX_RANGE_DAYS = 100  # a month view shows six weeks; a list view may ask for a quarter
MAX_SPAN = timedelta(days=14)  # one event (a multi-day workshop at the most)
PAST_GRACE = timedelta(minutes=5)  # "now" as filled in on a form a moment ago

Scope = Literal["mine", "manage"]

TYPE_LABELS: dict[CalendarEventType, str] = {
    CalendarEventType.TRAINING_SESSION: "training session",
    CalendarEventType.LIVE_CLASS: "live class",
    CalendarEventType.EXAMINATION: "examination",
    CalendarEventType.ASSIGNMENT_DEADLINE: "assignment deadline",
    CalendarEventType.COURSE_DEADLINE: "course completion deadline",
}
# what an update says changed, in this order
_DETAIL_FIELDS = (
    ("event_type", "the event type"), ("title", "the title"), ("location", "the place"),
    ("meeting_url", "the meeting link"), ("description", "the description"),
)


# ------------------------------------------------------------------------------------------------ rules
def event_day(starts_at: datetime) -> date:
    """The day an event belongs to for the batch rules: the organisation's date of its start."""
    return to_local(starts_at).date()


def sees(event_batch_id: uuid.UUID | None, day: date, enrolment_batch_id: uuid.UUID | None, batch_end: date | None) -> bool:
    """Whether a learner's enrolment shows an event of its course: a batch's event to that batch; a course-wide event to
    every enrolment whose batch has not ended by the event's day (an enrolment without a batch: always)."""
    if event_batch_id is not None:
        return enrolment_batch_id == event_batch_id
    return batch_end is None or batch_end >= day


def _field_error(field: str, message: str) -> HTTPException:
    """A 422 shaped like a validation error, so the form shows it under the field."""
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_ENTITY, [{"loc": ["body", field], "msg": message, "type": "value_error"}]
    )


def _check_not_past(starts_at: datetime, now: datetime) -> None:
    if starts_at < now - PAST_GRACE:
        raise _field_error("startsAt", "Choose a time that has not passed yet")


def _check_shape(event_type: CalendarEventType, starts_at: datetime, ends_at: datetime | None) -> None:
    """A deadline is a moment (no end); every other type is a span of at most MAX_SPAN."""
    if event_type in DEADLINE_EVENT_TYPES:
        if ends_at is not None:
            raise _field_error("endsAt", "A deadline has a due time only, no end")
        return
    if ends_at is None:
        raise _field_error("endsAt", "Choose when it ends")
    if ends_at <= starts_at:
        raise _field_error("endsAt", "The end must be after the start")
    if ends_at - starts_at > MAX_SPAN:
        raise _field_error("endsAt", "An event can last 14 days at the most")


def _range(start: datetime, end: datetime) -> tuple[datetime, datetime]:
    start, end = time_zones.to_naive_utc(start), time_zones.to_naive_utc(end)
    if end <= start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The end of the range must be after its start")
    if end - start > timedelta(days=MAX_RANGE_DAYS):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Ask for {MAX_RANGE_DAYS} days at the most")
    return start, end


# ------------------------------------------------------------------------------------------------ output
def _event_out(
    e: CalendarEvent, course_name: str, creator: str | None, batch_name: str | None, enrollment_id: int | None = None,
) -> CalendarEventOut:
    return CalendarEventOut(
        key=f"event-{e.id}", source="event", id=e.id, event_type=e.event_type, title=e.title, description=e.description,
        location=e.location, meeting_url=e.meeting_url, course_id=e.course_id, course_name=course_name,
        batch_id=e.batch_id, batch_name=batch_name, starts_at=e.starts_at, ends_at=e.ends_at, status=e.status,
        reschedule_count=e.reschedule_count, previous_starts_at=e.previous_starts_at, cancel_reason=e.cancel_reason,
        cancelled_at=e.cancelled_at, enrollment_id=enrollment_id, created_by_name=creator, updated_at=e.modified_at,
    )


def _deadline_out(
    batch_id: uuid.UUID, batch_name: str | None, course_id: int, course_name: str, deadline: date, *,
    learners: int | None = None, enrollment_id: int | None = None,
) -> CalendarEventOut:
    return CalendarEventOut(
        key=f"batch-{batch_id}", source="batch", event_type=CalendarEventType.COURSE_DEADLINE,
        title=f"{course_name}: completion deadline", course_id=course_id, course_name=course_name, batch_id=batch_id,
        batch_name=batch_name, all_day=True, date=deadline, learner_count=learners, enrollment_id=enrollment_id,
    )


def _sort_key(o: CalendarEventOut):
    # an all-day entry first on its day (its day starts at midnight UTC for ordering; the web app places it per zone)
    return o.starts_at or datetime.combine(o.date, datetime.min.time()), 0 if o.all_day else 1, o.key


# ------------------------------------------------------------------------------------------------ reading
def list_events(
    ctx: AuthContext, *, start: datetime, end: datetime, scope: Scope, course_id: int | None, batch_id: uuid.UUID | None,
    include_cancelled: bool,
) -> CalendarEventsOut:
    start, end = _range(start, end)
    zone = time_zones.zone_of(ctx.user)
    # the all-day deadlines of the days the range covers, as the caller's calendar shows them
    first_day = time_zones.local_date(start, zone)
    last_day = time_zones.local_date(end - timedelta(seconds=1), zone)
    if scope == "manage":
        if not ctx.has(MANAGE):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to perform this action")
        items = _managed(ctx, start, end, first_day, last_day, course_id, batch_id, include_cancelled)
    else:
        items = _mine(ctx, start, end, first_day, last_day, course_id, include_cancelled)
    return CalendarEventsOut(items=sorted(items, key=_sort_key), time_zone=time_zones.zone_name_of(ctx.user))


def _managed(ctx, start, end, first_day, last_day, course_id, batch_id, include_cancelled) -> list[CalendarEventOut]:
    rows = repo.events_between(
        ctx.db, ctx.tenant_id, start, end, course_id=course_id, batch_id=batch_id, include_cancelled=include_cancelled
    )
    names = repo.batch_names(ctx.db, ctx.tenant_id, [e.batch_id for e, _, _ in rows])
    items = [_event_out(e, cname, creator, names.get(e.batch_id)) for e, cname, creator in rows]
    for r in repo.batch_deadlines(ctx.db, ctx.tenant_id, first_day, last_day, course_id=course_id, batch_id=batch_id):
        items.append(_deadline_out(r.batch_id, r.batch_name, r.course_id, r.course_name, r.deadline, learners=r.learners))
    return items


def _mine(ctx, start, end, first_day, last_day, course_id, include_cancelled) -> list[CalendarEventOut]:
    assignments = [
        a for a in repo.learner_assignments(ctx.db, ctx.tenant_id, ctx.user_id) if course_id is None or a.course_id == course_id
    ]
    rows = repo.events_between(
        ctx.db, ctx.tenant_id, start, end, course_ids={a.course_id for a in assignments}, include_cancelled=include_cancelled
    )
    names = repo.batch_names(ctx.db, ctx.tenant_id, [e.batch_id for e, _, _ in rows])
    items = []
    for e, cname, creator in rows:
        enrolment = _enrolment_seeing(e, assignments)
        if enrolment is not None:
            items.append(_event_out(e, cname, creator, names.get(e.batch_id), enrolment.enrollment_id))
    for a in assignments:
        if a.batch_id and a.deadline and a.status != EnrollmentStatus.COMPLETED and first_day <= a.deadline <= last_day:
            items.append(_deadline_out(
                a.batch_id, a.batch_name, a.course_id, a.course_name, a.deadline, enrollment_id=a.enrollment_id
            ))
    return items


def _enrolment_seeing(e: CalendarEvent, assignments: Iterable):
    day = event_day(e.starts_at)
    return next(
        (a for a in assignments if a.course_id == e.course_id and sees(e.batch_id, day, a.batch_id, a.end_date)), None
    )


def get_event(ctx: AuthContext, event_id: int) -> CalendarEventOut:
    """One event: any of the organisation's for a manager, else only one on the caller's own calendar (404 otherwise)."""
    row = repo.event_row(ctx.db, ctx.tenant_id, event_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    e, cname, creator = row
    enrolment = _enrolment_seeing(e, repo.learner_assignments(ctx.db, ctx.tenant_id, ctx.user_id))
    if enrolment is None and not ctx.has(MANAGE):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    enrollment_id = enrolment.enrollment_id if enrolment is not None else None
    return _event_out(e, cname, creator, repo.batch_names(ctx.db, ctx.tenant_id, [e.batch_id]).get(e.batch_id), enrollment_id)


# ------------------------------------------------------------------------------------------------ changing
def _found(ctx: AuthContext, event_id: int) -> CalendarEvent:
    e = repo.get(ctx.db, ctx.tenant_id, event_id, lock=True)
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return e


def _course_and_batch(ctx: AuthContext, course_id: int, batch_id: uuid.UUID | None):
    """The organisation's active course, and the batch's name when one is given (one of that course's, not rejected)."""
    course = assigned_course(ctx.db, ctx.tenant_id, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if batch_id is None:
        return course, None
    rows = batch_repo.rows_for_batch(ctx.db, ctx.tenant_id, batch_id)
    if not rows or rows[0].course_id != course.id or not any(r.is_active for r in rows):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
    if rows[0].status == BatchStatus.REJECTED:
        raise HTTPException(status.HTTP_409_CONFLICT, "This batch was rejected, so it has no learners to schedule for")
    return course, rows[0].name


def create(ctx: AuthContext, request: Request, background: BackgroundTasks, body: CalendarEventIn) -> CalendarEventSaved:
    course, batch_name = _course_and_batch(ctx, body.course_id, body.batch_id)
    starts_at = time_zones.to_naive_utc(body.starts_at)
    ends_at = time_zones.to_naive_utc(body.ends_at) if body.ends_at else None
    _check_not_past(starts_at, utcnow())
    _check_shape(body.event_type, starts_at, ends_at)
    e = CalendarEvent(
        tenant_id=ctx.tenant_id, course_id=course.id, batch_id=body.batch_id, event_type=body.event_type, title=body.title,
        description=body.description, location=body.location, meeting_url=body.meeting_url, starts_at=starts_at,
        ends_at=ends_at, created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    repo.add(ctx.db, e)
    ctx.db.flush()
    notified = _notify(ctx, background, e, course.name, batch_name, NotificationEvent.CALENDAR_EVENT_SCHEDULED)
    _audit(ctx, request, "calendar_event_created", e, {
        "courseId": course.id, "batchId": str(e.batch_id) if e.batch_id else None, "type": e.event_type.value,
        "startsAt": e.starts_at.isoformat(), "notified": notified,
    })
    ctx.db.commit()
    return CalendarEventSaved(event=_event_out(e, course.name, ctx.user.name, batch_name), notified=notified)


def update(
    ctx: AuthContext, request: Request, background: BackgroundTasks, event_id: int, body: CalendarEventUpdate,
) -> CalendarEventSaved:
    """Saves the event as sent. A new start or end reschedules it (the learners are told the new and the old time); other
    changes are an update (they are told what changed). Nothing changed: nothing is saved or sent."""
    e = _found(ctx, event_id)
    if e.status == CalendarEventStatus.CANCELLED:
        raise HTTPException(status.HTTP_409_CONFLICT, "This event was cancelled; schedule a new one instead")
    course, batch_name = _course_and_batch(ctx, e.course_id, e.batch_id)
    starts_at = time_zones.to_naive_utc(body.starts_at)
    ends_at = time_zones.to_naive_utc(body.ends_at) if body.ends_at else None
    rescheduled = (starts_at, ends_at) != (e.starts_at, e.ends_at)
    changes = [label for field, label in _DETAIL_FIELDS if getattr(body, field) != getattr(e, field)]
    if not rescheduled and not changes:
        return CalendarEventSaved(event=_event_out(e, course.name, _creator(ctx, e), batch_name), notified=0)

    now = utcnow()
    if rescheduled:
        _check_not_past(starts_at, now)
    _check_shape(body.event_type, starts_at, ends_at)  # a type change alone can turn a span into a deadline or back
    old_start, old_end = e.starts_at, e.ends_at
    e.event_type, e.title, e.description = body.event_type, body.title, body.description
    e.location, e.meeting_url, e.updated_by = body.location, body.meeting_url, ctx.user_id
    if rescheduled:
        e.previous_starts_at, e.starts_at, e.ends_at = old_start, starts_at, ends_at
        e.reschedule_count += 1
    e.modified_at = now
    ctx.db.flush()

    notified = 0
    if (e.ends_at or e.starts_at) > now:  # nobody is told about changes to an event that is over
        if rescheduled:
            notified = _notify(
                ctx, background, e, course.name, batch_name, NotificationEvent.CALENDAR_EVENT_RESCHEDULED,
                previous=(old_start, old_end),
            )
        else:
            notified = _notify(
                ctx, background, e, course.name, batch_name, NotificationEvent.CALENDAR_EVENT_UPDATED,
                changes=_join(changes),
            )
    _audit(ctx, request, "calendar_event_rescheduled" if rescheduled else "calendar_event_updated", e, {
        "changes": [f for f, label in _DETAIL_FIELDS if label in changes],
        **({"from": old_start.isoformat(), "to": e.starts_at.isoformat()} if rescheduled else {}), "notified": notified,
    })
    ctx.db.commit()
    return CalendarEventSaved(event=_event_out(e, course.name, _creator(ctx, e), batch_name), notified=notified)


def cancel(
    ctx: AuthContext, request: Request, background: BackgroundTasks, event_id: int, body: CalendarEventCancel,
) -> CalendarEventSaved:
    """Cancels it: it stays on the calendars, marked as cancelled, and its learners are told (with the reason)."""
    e = _found(ctx, event_id)
    if e.status == CalendarEventStatus.CANCELLED:
        raise HTTPException(status.HTTP_409_CONFLICT, "This event is already cancelled")
    now = utcnow()
    if (e.ends_at or e.starts_at) <= now:
        raise HTTPException(status.HTTP_409_CONFLICT, "This event is already over, so it cannot be cancelled")
    course = assigned_course(ctx.db, ctx.tenant_id, e.course_id, active_only=False)
    course_name = course.name if course else ""
    batch_name = repo.batch_names(ctx.db, ctx.tenant_id, [e.batch_id]).get(e.batch_id)
    e.status, e.cancel_reason, e.cancelled_at, e.cancelled_by = CalendarEventStatus.CANCELLED, body.reason, now, ctx.user_id
    e.updated_by, e.modified_at = ctx.user_id, now
    ctx.db.flush()
    notified = _notify(ctx, background, e, course_name, batch_name, NotificationEvent.CALENDAR_EVENT_CANCELLED)
    _audit(ctx, request, "calendar_event_cancelled", e, {"reason": body.reason, "notified": notified})
    ctx.db.commit()
    return CalendarEventSaved(event=_event_out(e, course_name, _creator(ctx, e), batch_name), notified=notified)


def _creator(ctx: AuthContext, e: CalendarEvent) -> str | None:
    if e.created_by is None:
        return None
    return user_repo.names_by_ids(ctx.db, ctx.tenant_id, [e.created_by]).get(e.created_by)


def _join(parts: list[str]) -> str:
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]


def _audit(ctx: AuthContext, request: Request, action: str, e: CalendarEvent, details: dict) -> None:
    audit.record(
        ctx.db, request, action=action, tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type=ENTITY, entity_id=e.id, details=details,
    )


# ------------------------------------------------------------------------------------------------ notifying
@dataclass(frozen=True)
class Recipient:
    user_id: int
    enrollment_id: int


def audience(ctx: AuthContext, e: CalendarEvent, *, days: Iterable[date]) -> list[Recipient]:
    """The learners whose calendar shows the event on any of `days` (a reschedule: the old day and the new), once each."""
    days = set(days)
    out: dict[int, Recipient] = {}
    for r in repo.event_audience(ctx.db, ctx.tenant_id, e.course_id, e.batch_id):
        if r.user_id not in out and any(sees(e.batch_id, d, r.batch_id, r.end_date) for d in days):
            out[r.user_id] = Recipient(r.user_id, r.enrollment_id)
    return list(out.values())


def _notify(
    ctx: AuthContext, background: BackgroundTasks, e: CalendarEvent, course_name: str, batch_name: str | None,
    kind: NotificationEvent, *, previous: tuple[datetime, datetime | None] | None = None, changes: str = "",
) -> int:
    days = {event_day(e.starts_at)} | ({event_day(previous[0])} if previous else set())
    recipients = audience(ctx, e, days=days)
    if not recipients:
        return 0
    zones = {u.id: time_zones.zone_of(u) for u in user_repo.users_by_ids(ctx.db, ctx.tenant_id, {r.user_id for r in recipients})}
    details = "\n".join(line for line in (
        f"Batch: {batch_name}" if batch_name else "",
        f"Where: {e.location}" if e.location else "",
        f"Join online: {e.meeting_url}" if e.meeting_url else "",
    ) if line)
    shared = {
        "course_name": course_name, "batch_name": batch_name or "All batches", "event_title": e.title,
        "event_type": TYPE_LABELS[e.event_type], "event_details": details, "location": e.location or "",
        "meeting_link": e.meeting_url or "", "changed_by": ctx.user.name, "changes": changes,
        "cancel_reason": f"Reason: {e.cancel_reason}" if e.cancel_reason else "",
    }
    per_learner = []
    for r in recipients:
        zone = zones.get(r.user_id) or time_zones.zone_of(None)
        values = {"event_time": time_zones.fmt_span(e.starts_at, e.ends_at, zone)}
        if previous:
            values["previous_time"] = time_zones.fmt_span(previous[0], previous[1], zone)
        link = f"/calendar?date={time_zones.local_date(e.starts_at, zone):%Y-%m-%d}&event={e.id}"
        per_learner.append((r.user_id, values, link))
    outcome = notification_events.calendar_event(
        ctx.db, background, kind, tenant_id=ctx.tenant_id, event_id=e.id, values=shared, learners=per_learner,
        actor_id=ctx.user_id,
    )
    return outcome.recipients
