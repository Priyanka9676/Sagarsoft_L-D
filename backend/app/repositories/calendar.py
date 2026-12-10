"""calendar_events queries, and the batch facts the calendar is built from."""
from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from ..models import Course, Batch, CalendarEvent, Enrollment, LmsUser
from ..core.enums import BatchStatus, CalendarEventStatus, EnrollmentStatus

ROW_CAP = 2000  # entries of one calendar range; a month of a large organisation stays far below it


def add(db: Session, event: CalendarEvent) -> None:
    db.add(event)


def get(db: Session, event_id: int, *, lock: bool = False) -> CalendarEvent | None:
    q = select(CalendarEvent).where(
        CalendarEvent.id == event_id, CalendarEvent.is_active.is_(True)
    )
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return db.scalars(q).first()


def _overlaps(start: datetime, end: datetime):
    """Events that touch [start, end): a deadline inside it, a span that overlaps it."""
    return or_(
        and_(CalendarEvent.ends_at.is_(None), CalendarEvent.starts_at >= start, CalendarEvent.starts_at < end),
        and_(CalendarEvent.ends_at.is_not(None), CalendarEvent.starts_at < end, CalendarEvent.ends_at > start),
    )


def events_between(
    db: Session, start: datetime, end: datetime, *, course_ids=None, course_id: int | None = None,
    batch_id: uuid.UUID | None = None, include_cancelled: bool = True,
):
    """Rows (event, course name, creator's name) in time order. `course_ids`: only those courses (a learner's)."""
    stmt = (
        select(CalendarEvent, Course.name, LmsUser.name)
        .join(Course, Course.id == CalendarEvent.course_id)
        .outerjoin(LmsUser, (LmsUser.id == CalendarEvent.created_by))
        .where(CalendarEvent.is_active.is_(True), _overlaps(start, end))
    )
    if course_ids is not None:
        if not course_ids:
            return []
        stmt = stmt.where(CalendarEvent.course_id.in_(list(course_ids)))
    if course_id is not None:
        stmt = stmt.where(CalendarEvent.course_id == course_id)
    if batch_id is not None:
        stmt = stmt.where(CalendarEvent.batch_id == batch_id)
    if not include_cancelled:
        stmt = stmt.where(CalendarEvent.status != CalendarEventStatus.CANCELLED)
    return db.execute(stmt.order_by(CalendarEvent.starts_at, CalendarEvent.id).limit(ROW_CAP)).all()


def event_row(db: Session, event_id: int):
    """(event, course name, creator's name), or None."""
    return db.execute(
        select(CalendarEvent, Course.name, LmsUser.name)
        .join(Course, Course.id == CalendarEvent.course_id)
        .outerjoin(LmsUser, (LmsUser.id == CalendarEvent.created_by))
        .where(CalendarEvent.id == event_id, CalendarEvent.is_active.is_(True))
    ).first()


def _batch_join():
    return (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id)


def _open_assignment():
    """The enrolment counts for the calendar: it and its learner are active, and its batch (if any) is scheduled."""
    return and_(
        Enrollment.is_active.is_(True), LmsUser.is_active.is_(True),
        or_(Enrollment.batch_id.is_(None), and_(Batch.is_active.is_(True), Batch.status == BatchStatus.SCHEDULED)),
    )


def learner_assignments(db: Session, user_id: int):
    """The user's enrolments in active courses, as rows (enrollment_id, course_id, course_name, batch_id, batch_name,
    status, end_date, deadline): what decides which events they see and which deadlines are theirs."""
    stmt = (
        select(
            Enrollment.id.label("enrollment_id"), Enrollment.course_id, Course.name.label("course_name"),
            Enrollment.batch_id, Batch.name.label("batch_name"), Enrollment.status, Batch.end_date,
            func.coalesce(Batch.due_date, Batch.end_date).label("deadline"),
        )
        .join(LmsUser, (LmsUser.id == Enrollment.user_id))
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(Batch, _batch_join())
        .where(Enrollment.user_id == user_id, _open_assignment(), Course.is_active.is_(True))
        .order_by(Enrollment.id)
    )
    return db.execute(stmt).all()


def event_audience(db: Session, course_id: int, batch_id: uuid.UUID | None):
    """Rows (enrollment_id, user_id, batch_id, end_date) of the learners an event of the course (or batch) may concern;
    the service narrows them with the same rule the calendar uses (services/calendar.sees)."""
    stmt = (
        select(Enrollment.id.label("enrollment_id"), Enrollment.user_id, Enrollment.batch_id, Batch.end_date)
        .join(LmsUser, (LmsUser.id == Enrollment.user_id))
        .outerjoin(Batch, _batch_join())
        .where(Enrollment.course_id == course_id, _open_assignment())
        .order_by(Enrollment.id)
    )
    if batch_id is not None:
        stmt = stmt.where(Enrollment.batch_id == batch_id)
    return db.execute(stmt).all()


def batch_deadlines(
    db: Session, first_day: date, last_day: date, *, course_id: int | None = None,
    batch_id: uuid.UUID | None = None,
):
    """One row per scheduled batch whose completion deadline (due date, else end date) falls in [first_day, last_day]:
    (batch_id, batch_name, course_id, course_name, deadline, learners, pending)."""
    deadline = func.coalesce(Batch.due_date, Batch.end_date)
    stmt = (
        select(
            Batch.batch_id, func.min(Batch.name).label("batch_name"), Batch.course_id, func.min(Course.name).label("course_name"),
            func.min(deadline).label("deadline"), func.count(Enrollment.id).label("learners"),
            func.count(Enrollment.id).filter(Enrollment.status != EnrollmentStatus.COMPLETED).label("pending"),
        )
        .join(Course, Course.id == Batch.course_id)
        .join(LmsUser, (LmsUser.id == Batch.user_id))
        .outerjoin(Enrollment, _batch_join() & Enrollment.is_active.is_(True))
        .where(
            Batch.is_active.is_(True), Batch.status == BatchStatus.SCHEDULED,
            LmsUser.is_active.is_(True), deadline >= first_day, deadline <= last_day, Course.is_active.is_(True),
        )
        .group_by(Batch.batch_id, Batch.course_id)
        .order_by(func.min(deadline), func.min(Batch.name))
        .limit(ROW_CAP)
    )
    if course_id is not None:
        stmt = stmt.where(Batch.course_id == course_id)
    if batch_id is not None:
        stmt = stmt.where(Batch.batch_id == batch_id)
    return db.execute(stmt).all()


def batch_names(db: Session, batch_ids) -> dict[uuid.UUID, str]:
    ids = {b for b in batch_ids if b is not None}
    if not ids:
        return {}
    rows = db.execute(
        select(Batch.batch_id, func.min(Batch.name)).where(Batch.batch_id.in_(list(ids)))
        .group_by(Batch.batch_id)
    )
    return {b: n for b, n in rows}
