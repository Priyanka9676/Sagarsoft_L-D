"""The notification events, one function each, called by the services where the event happens (inside their transaction,
before they commit). Each gathers the type's values and queues it with dispatcher.notify: it never raises, and queues
nothing when the type is switched off. The scheduled ones (upcoming class, assessment deadline) live in scheduler.py."""
from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import date, datetime
from decimal import Decimal

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from ...models import Course, Batch, CourseAnnouncement, Enrollment, LmsCertificate, LmsUser
from ...core.utils import to_local, utcnow
from ...core.enums import NotificationEvent as E
from ..repositories import audience as audience_repo
from .dispatcher import Learner, Notice, Outcome, notify


def fmt_date(d: date | datetime | None) -> str:
    if d is None:
        return ""
    if isinstance(d, datetime):
        d = to_local(d)
    return d.strftime("%d %b %Y")


def local_today() -> date:
    """Today where the organisation is (DISPLAY_TIMEZONE): what "tomorrow" in a reminder and "once a day" mean."""
    return to_local(utcnow()).date()


def today_text() -> str:
    return fmt_date(local_today())


def course_link(enrollment_id: int) -> str:
    """Where a learner's notification about one of their courses leads (the web app's course page)."""
    return f"/my-learning/{enrollment_id}"


def _pct(value: Decimal | float | int) -> str:
    return f"{float(value):g}%"


def course_enrolled(
    db: Session, background: BackgroundTasks | None, *, course: Course, batch: Batch,
    user_ids: Sequence[int], actor_id: int | None,
) -> Outcome:
    """The learners got a new enrolment in the batch."""
    if not user_ids:
        return Outcome()
    enrollment_of = audience_repo.enrollment_ids(db, course.id, batch.batch_id, user_ids)
    return notify(db, Notice(
        E.COURSE_ENROLLED,
        [Learner(uid, link=course_link(enrollment_of[uid]) if uid in enrollment_of else "/my-learning") for uid in user_ids],
        {
            "course_name": course.name, "batch_name": batch.name, "start_date": fmt_date(batch.start_date),
            "end_date": fmt_date(batch.end_date), "due_date": fmt_date(batch.due_date or batch.end_date),
        },
        entity_type="batch", entity_id=str(batch.batch_id), actor_id=actor_id,
    ), background)


def assignment_submitted(
    db: Session, background: BackgroundTasks | None, *, user: LmsUser, enrollment: Enrollment, course: Course,
    score_pct: Decimal | float, pass_score: float, passed: bool, attempt_no: int,
) -> Outcome:
    return notify(db, Notice(
        E.ASSIGNMENT_SUBMITTED, [Learner(user.id, link=course_link(enrollment.id))],
        {
            "course_name": course.name, "score": _pct(score_pct), "pass_score": _pct(pass_score),
            "result": "Passed" if passed else "Not passed", "attempt_no": str(attempt_no), "submitted_on": today_text(),
        },
        entity_type="enrollment", entity_id=enrollment.id, actor_id=user.id,
    ), background)


def certificate_issued(
    db: Session, background: BackgroundTasks | None, *, user: LmsUser, enrollment: Enrollment, course: Course,
    certificate: LmsCertificate,
) -> Outcome:
    return notify(db, Notice(
        E.CERTIFICATE_ISSUED, [Learner(user.id, link=course_link(enrollment.id))],
        {
            "course_name": course.name, "completed_on": fmt_date(enrollment.completed_at or utcnow()),
            "certificate_number": certificate.number, "valid_until": fmt_date(certificate.valid_until) or "No expiry",
        },
        entity_type="enrollment", entity_id=enrollment.id, actor_id=user.id,
    ), background)


def course_updated(
    db: Session, background: BackgroundTasks | None, *, course: Course, summary: str, actor_id: int | None,
) -> Outcome:
    """The learners still taking the course, at most once a day per course (the first change of the day is described)."""
    if not course.is_active:
        return Outcome()
    # whether an assignment is still open is decided on the UTC date, like everywhere else in the LMS
    learners = audience_repo.course_learners(db, course.id, utcnow().date(), include_completed=False)
    today = local_today()
    return notify(db, Notice(
        E.COURSE_UPDATED, [Learner(uid, link=course_link(eid)) for eid, uid in learners],
        {"course_name": course.name, "update_summary": summary, "updated_on": fmt_date(today)},
        entity_type="course", entity_id=course.id, dedupe_key=f"course_updated:{course.id}:{today:%Y%m%d}", actor_id=actor_id,
    ), background)


def announcement_link(enrollment_id: int | None) -> str:
    """Where an announcement leads: the course page for a course's learners, otherwise the notifications page."""
    return course_link(enrollment_id) if enrollment_id is not None else "/notifications"


def course_announcement(
    db: Session, background: BackgroundTasks | None, *, announcement: CourseAnnouncement, course: Course | None,
    recipients: Iterable[Learner], audience_label: str, posted_by: str,
) -> Outcome:
    """An announcement to its audience. `course_name` is the course, or the audience's name when it is not a course's
    learners, so the texts written for course announcements still read well. An important one starts its title with
    `priority_tag`."""
    return notify(db, Notice(
        E.COURSE_ANNOUNCEMENT, list(recipients),
        {
            "course_name": course.name if course else audience_label, "audience_name": audience_label,
            "announcement_title": announcement.title, "announcement_message": announcement.message,
            "priority_tag": "Important: " if announcement.priority == "important" else "",
            "posted_by": posted_by, "posted_on": today_text(),
        },
        entity_type="announcement", entity_id=announcement.id, actor_id=announcement.created_by,
    ), background)


def calendar_event(
    db: Session, background: BackgroundTasks | None, kind: E, *, event_id: int,
    values: Mapping[str, object], learners: Iterable[tuple[int, Mapping[str, object], str]], actor_id: int | None,
) -> Outcome:
    """A calendar event was scheduled, rescheduled, updated or cancelled. `learners` are (user id, the values written in
    their own time zone, the link to the event on their calendar)."""
    return notify(db, Notice(
        kind, [Learner(uid, own, link) for uid, own, link in learners], values,
        entity_type="calendar_event", entity_id=event_id, actor_id=actor_id,
    ), background)


def training_reminders(
    db: Session, background: BackgroundTasks | None, *, pending: Iterable[tuple], actor_id: int | None,
) -> Outcome:
    """`pending` rows are (enrolment id, user id, course name, due date, end date): one reminder each."""
    learners = [
        Learner(uid, {"course_name": cname, "due_date": fmt_date(due or end), "end_date": fmt_date(end)}, course_link(eid))
        for eid, uid, cname, due, end in pending
    ]
    return notify(db, Notice(E.TRAINING_REMINDER, learners, entity_type="enrollment", actor_id=actor_id), background)
