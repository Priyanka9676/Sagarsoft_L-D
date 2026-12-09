"""Scheduled notifications, run by the background loop in app/main.py every KANVAS_LMS_NOTIFICATION_SCHEDULER_MINUTES:

* Upcoming Class: before a batch starts, on each of the type's reminder days.
* Assessment Deadline: before the due date (else the end date) of a course with a final assessment the learner has not
  passed yet, on each of the reminder days.
* E-mails a restart interrupted are sent again (up to KANVAS_LMS_NOTIFICATION_EMAIL_MAX_ATTEMPTS tries).

Safe to run at any time and as often as wanted: every reminder carries a dedupe key holding the batch, the date and the
interval, so each one goes out once per learner. A run that missed a day sends the reminder that is due now (see
catalog.reminder_bucket), never a burst of old ones.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date, timedelta

from sqlalchemy.orm import Session

from ...core.config import get_settings
from ...core.database import SessionLocal
from ...core.utils import utcnow
from ...core.enums import NotificationEvent as E
from ...repositories import notification_audience as audience_repo, notifications as repo
from ..learning_progress import FINAL_CATEGORY
from . import catalog, config
from .delivery import deliver_emails
from .dispatcher import Learner, Notice, notify
from .events import course_link, fmt_date, local_today

log = logging.getLogger("kanvas.lms.notifications")
STALE_MINUTES = 10  # a pending e-mail untouched for this long was interrupted (a chunk is sent in well under a minute)
RESEND_CAP = 500  # interrupted e-mails resent per run


def run_scheduled_notifications(today: date | None = None) -> dict[str, int]:
    """One scheduler run (`today`: the organisation's date, by default). Returns counts for the log."""
    today = today or local_today()
    totals: defaultdict[str, int] = defaultdict(int)
    with SessionLocal() as db:
        tenants = audience_repo.active_tenants(db)
    for tenant_id, tenant_name in tenants:
        try:
            with SessionLocal() as db:
                email_ids = _queue_reminders(db, tenant_id, tenant_name, today, totals)
                db.commit()
            for status, n in deliver_emails(email_ids).items():
                totals[f"email_{status}"] += n
        except Exception:  # noqa: BLE001 - one tenant's problem must not stop the others
            log.exception("notification scheduler failed for tenant %s", tenant_id)
    try:
        for status, n in resend_interrupted().items():
            totals[f"email_{status}"] += n
    except Exception:  # noqa: BLE001
        log.exception("notification scheduler could not resend interrupted e-mails")
    done = {k: v for k, v in totals.items() if v}
    if done:
        log.info("notification scheduler: %s", done)
    return done


def resend_interrupted() -> dict[str, int]:
    s = get_settings()
    now = utcnow()
    cutoff = now - timedelta(minutes=STALE_MINUTES)
    with SessionLocal() as db:
        repo.give_up_stale(db, cutoff, s.lms_notification_email_max_attempts, now)
        ids = repo.stale_pending_ids(db, cutoff, s.lms_notification_email_max_attempts, RESEND_CAP)
        db.commit()
    return deliver_emails(ids)


def _queue_reminders(db: Session, tenant_id: int, tenant_name: str, today: date, totals) -> list[int]:
    email_ids: list[int] = []
    for event, job in ((E.CLASS_UPCOMING, _class_upcoming), (E.ASSESSMENT_DEADLINE, _assessment_deadline)):
        cfg = config.resolve(db, tenant_id, event)
        if not cfg.sends_anything or not cfg.reminder_days:
            continue
        for notice in job(db, tenant_id, today, cfg.reminder_days):
            notice.values = {**notice.values, "tenant_name": tenant_name}
            outcome = notify(db, notice)
            totals[event.value] += outcome.recipients
            email_ids += outcome.email_log_ids
    return email_ids


def _reminder_values(days_left: int) -> dict[str, str]:
    return {"days_left": str(days_left), "when": catalog.when_text(days_left)}


def _class_upcoming(db: Session, tenant_id: int, today: date, days: tuple[int, ...]) -> list[Notice]:
    """One notice per batch whose start is due for a reminder."""
    batches: dict = defaultdict(list)
    for r in audience_repo.upcoming_batch_starts(db, tenant_id, today, today + timedelta(days=max(days))):
        batches[(r.batch_id, r.start_date)].append(r)
    notices = []
    for (batch_id, start), rows in batches.items():
        days_left = (start - today).days
        bucket = catalog.reminder_bucket(days_left, days)
        if bucket is None:
            continue
        first = rows[0]
        notices.append(Notice(
            E.CLASS_UPCOMING, tenant_id, [Learner(r.user_id, link=course_link(r.enrollment_id)) for r in rows],
            {
                "course_name": first.course_name, "batch_name": first.batch_name, "start_date": fmt_date(start),
                "end_date": fmt_date(first.end_date), **_reminder_values(days_left),
            },
            entity_type="batch", entity_id=str(batch_id), dedupe_key=f"class_upcoming:{batch_id}:{start:%Y%m%d}:{bucket}",
        ))
    return notices


def _assessment_deadline(db: Session, tenant_id: int, today: date, days: tuple[int, ...]) -> list[Notice]:
    """One notice per batch whose assessment deadline is due for a reminder (its learners who have not passed yet)."""
    batches: dict = defaultdict(list)
    rows = audience_repo.assessment_deadlines(
        db, tenant_id, today, today + timedelta(days=max(days)), final_category=FINAL_CATEGORY
    )
    for r in rows:
        batches[(r.batch_id, r.deadline)].append(r)
    notices = []
    for (batch_id, deadline), rows in batches.items():
        days_left = (deadline - today).days
        bucket = catalog.reminder_bucket(days_left, days)
        if bucket is None:
            continue
        first = rows[0]
        notices.append(Notice(
            E.ASSESSMENT_DEADLINE, tenant_id, [Learner(r.user_id, link=course_link(r.enrollment_id)) for r in rows],
            {
                "course_name": first.course_name, "batch_name": first.batch_name, "due_date": fmt_date(deadline),
                **_reminder_values(days_left),
            },
            entity_type="batch", entity_id=str(batch_id),
            dedupe_key=f"assessment_deadline:{batch_id}:{deadline:%Y%m%d}:{bucket}",
        ))
    return notices
