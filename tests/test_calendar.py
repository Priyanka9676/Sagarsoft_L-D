"""The calendar through the real routes: who sees which events, completion deadlines from the batches, creating, updating,
rescheduling and cancelling events (and the notifications each sends, written in each learner's own time zone), and the
user's time zone setting."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from app import models as lm
from app.services import calendar as calendar_service
from app.services import time_zones

from .conftest import World as W
from .test_notifications import (  # noqa: F401  (fixtures: imported so pytest finds them here)
    ADMIN, ADMIN_PRIVILEGES, BETA_USER, LIAM, LINA, MANAGER, client, configure, create_batch, inbox, isolated, people,
)

MANAGE = ADMIN_PRIVILEGES + ("calendar.manage",)
NEW_YORK = "America/New_York"


def at(days: int, hour: int = 10, minute: int = 0) -> datetime:
    """A UTC moment `days` from today."""
    d = datetime.now(timezone.utc).date() + timedelta(days=days)
    return datetime(d.year, d.month, d.day, hour, minute, tzinfo=timezone.utc)


def iso(dt: datetime) -> str:
    return dt.isoformat().replace("+00:00", "Z")


@pytest.fixture()
def cal(client):
    """`cal(user_id=ADMIN, *privileges)`: signed in as an instructor (calendar.manage) by default."""
    return lambda user_id=ADMIN, *privileges: client(user_id, *(privileges or MANAGE))


@pytest.fixture()
def batch(client):
    """Lina and Liam in a batch of the live course: starts in 10 days, runs 30, due on day 35."""
    return create_batch(client, [LINA, LIAM], due=date.today() + timedelta(days=35))["batchId"]


def schedule(cal, **body):
    payload = {"courseId": W.live, "eventType": "live_class", "title": "Fire drill walkthrough",
               "startsAt": iso(at(12, 15)), "endsAt": iso(at(12, 16)), **body}
    r = cal().post("/lms/calendar/events", json=payload)
    assert r.status_code == 201, r.text
    return r.json()


def calendar(cal, user_id, *, days=(0, 60), scope="mine", **params):
    privileges = MANAGE if scope == "manage" else ("learning.view",)
    r = cal(user_id, *privileges).get("/lms/calendar/events", params={
        "start": iso(at(days[0], 0)), "end": iso(at(days[1], 0)), "scope": scope, **params,
    })
    assert r.status_code == 200, r.text
    return r.json()


def keys(listing, source="event"):
    return [i["title"] for i in listing["items"] if i["source"] == source]


# -------------------------------------------------------------------------------------------------- who sees what
def test_a_course_wide_event_reaches_every_learner_of_the_course(db, cal, batch):
    saved = schedule(cal, location="Training Room 4", meetingUrl="https://meet.example.com/drill")
    assert saved["notified"] == 4  # Lina and Liam (batch), Ann and Bob (enrolled without a batch)
    ev = saved["event"]
    assert ev["status"] == "scheduled" and ev["batchId"] is None and ev["createdByName"] == "Ada Admin"
    for uid in (LINA, LIAM, W.learner_a, W.learner_b):
        assert keys(calendar(cal, uid)) == ["Fire drill walkthrough"]
    assert keys(calendar(cal, MANAGER)) == []  # not enrolled
    (n,) = inbox(db, LINA, "calendar_event_scheduled")
    assert n.title == "Scheduled: Fire drill walkthrough"
    assert n.link == f"/calendar?date={at(12, 15).astimezone(ZoneInfo('Asia/Kolkata')):%Y-%m-%d}&event={ev['id']}"
    assert inbox(db, ADMIN, "calendar_event_scheduled") == []  # whoever scheduled it gets no copy


def test_another_organisation_never_sees_the_event(cal, batch, people):
    schedule(cal)
    r = cal(BETA_USER, "learning.view").get("/lms/calendar/events", params={"start": iso(at(0, 0)), "end": iso(at(60, 0))})
    assert r.json()["items"] == []


def test_a_batch_event_is_only_for_that_batch(db, cal, batch):
    saved = schedule(cal, batchId=batch, title="Batch kick-off")
    assert saved["notified"] == 2 and saved["event"]["batchName"] == "Batch A"
    assert keys(calendar(cal, LINA)) == ["Batch kick-off"]
    assert keys(calendar(cal, W.learner_a)) == []
    assert inbox(db, W.learner_a, "calendar_event_scheduled") == []


def test_a_course_wide_event_after_a_batch_ends_is_not_on_that_batch_calendar(cal, batch):
    schedule(cal, title="Late session", startsAt=iso(at(50, 9)), endsAt=iso(at(50, 10)))  # the batch ended on day 40
    assert keys(calendar(cal, LINA)) == []
    assert keys(calendar(cal, W.learner_a)) == ["Late session"]  # no batch: no end


def test_the_completion_deadline_comes_from_the_batch(cal, batch):
    mine = calendar(cal, LINA)
    (deadline,) = [i for i in mine["items"] if i["source"] == "batch"]
    assert deadline["eventType"] == "course_deadline" and deadline["allDay"] and deadline["date"] == str(date.today() + timedelta(days=35))
    assert deadline["enrollmentId"] and deadline["batchName"] == "Batch A"
    managed = calendar(cal, ADMIN, scope="manage")
    (row,) = [i for i in managed["items"] if i["source"] == "batch"]
    assert row["learnerCount"] == 2 and row["key"] == f"batch-{batch}"


def test_the_range_decides_what_is_listed(cal, batch):
    schedule(cal)
    assert keys(calendar(cal, LINA, days=(13, 20))) == []
    assert keys(calendar(cal, LINA, days=(12, 13))) == ["Fire drill walkthrough"]


def test_the_manage_view_filters_by_course_and_needs_the_privilege(cal, batch):
    schedule(cal)
    assert keys(calendar(cal, ADMIN, scope="manage", courseId=W.live)) == ["Fire drill walkthrough"]
    assert keys(calendar(cal, ADMIN, scope="manage", courseId=W.tenant_made)) == []
    r = cal(LINA, "learning.view").get("/lms/calendar/events", params={
        "start": iso(at(0, 0)), "end": iso(at(30, 0)), "scope": "manage",
    })
    assert r.status_code == 403


def test_one_event_can_be_opened_by_its_learners_only(cal, batch):
    ev = schedule(cal, batchId=batch)["event"]
    assert cal(LINA, "learning.view").get(f"/lms/calendar/events/{ev['id']}").json()["enrollmentId"]
    assert cal(W.learner_a, "learning.view").get(f"/lms/calendar/events/{ev['id']}").status_code == 404
    assert cal().get(f"/lms/calendar/events/{ev['id']}").status_code == 200  # a manager


# -------------------------------------------------------------------------------------------------- time zones
def test_each_learner_reads_the_time_in_their_own_time_zone(db, cal, batch):
    db.get(lm.LmsUser, LINA).time_zone = NEW_YORK
    db.commit()
    start, end = at(12, 15), at(12, 16, 30)
    schedule(cal, startsAt=iso(start), endsAt=iso(end))
    ny, ist = ZoneInfo(NEW_YORK), ZoneInfo("Asia/Kolkata")
    (lina,) = inbox(db, LINA, "calendar_event_scheduled")
    (liam,) = inbox(db, LIAM, "calendar_event_scheduled")
    assert start.astimezone(ny).strftime("%H:%M") + " - " + end.astimezone(ny).strftime("%H:%M") in lina.message
    assert lina.message.endswith(start.astimezone(ny).strftime("%Z"))
    assert "20:30 - 22:00 IST" in liam.message  # the organisation's zone
    assert calendar(cal, LINA)["timeZone"] == NEW_YORK and calendar(cal, LIAM)["timeZone"] == "Asia/Kolkata"


def test_a_span_over_midnight_names_both_days():
    zone = ZoneInfo("UTC")
    text = time_zones.fmt_span(datetime(2026, 12, 5, 22), datetime(2026, 12, 6, 1), zone)
    assert text == "Sat, 05 Dec 2026, 22:00 - Sun, 06 Dec 2026, 01:00 UTC"
    assert time_zones.fmt_span(datetime(2026, 12, 5, 22), None, ZoneInfo("Asia/Kolkata")) == "Sun, 06 Dec 2026, 03:30 IST"


def test_a_user_sets_and_clears_their_time_zone(db, cal):
    api = cal(LINA, "learning.view")
    me = api.put("/lms/auth/me/time-zone", json={"timeZone": NEW_YORK}).json()
    assert me["timeZone"] == NEW_YORK and me["tenant"]["timeZone"] == "Asia/Kolkata"
    db.expire_all()
    assert db.get(lm.LmsUser, LINA).time_zone == NEW_YORK
    assert api.put("/lms/auth/me/time-zone", json={"timeZone": "Mars/Olympus"}).status_code == 422
    assert api.put("/lms/auth/me/time-zone", json={"timeZone": ""}).json()["timeZone"] is None
    db.expire_all()
    assert db.get(lm.LmsUser, LINA).time_zone is None


def test_times_are_stored_in_utc_whatever_offset_is_sent(db, cal, batch):
    ev = schedule(cal, startsAt=at(12, 15).astimezone(ZoneInfo("Asia/Kolkata")).isoformat(),
                  endsAt=iso(at(12, 16)))["event"]
    assert ev["startsAt"] == iso(at(12, 15))
    assert db.get(lm.CalendarEvent, ev["id"]).starts_at == at(12, 15).replace(tzinfo=None)


# -------------------------------------------------------------------------------------------------- changing events
def test_rescheduling_moves_it_on_every_calendar_and_tells_the_learners(db, cal, batch):
    ev = schedule(cal)["event"]
    body = {"eventType": "live_class", "title": ev["title"], "startsAt": iso(at(14, 15)), "endsAt": iso(at(14, 16))}
    saved = cal().put(f"/lms/calendar/events/{ev['id']}", json=body).json()
    assert saved["notified"] == 4
    moved = saved["event"]
    assert moved["startsAt"] == iso(at(14, 15)) and moved["previousStartsAt"] == iso(at(12, 15)) and moved["rescheduleCount"] == 1
    assert keys(calendar(cal, LINA, days=(12, 13))) == [] and keys(calendar(cal, LINA, days=(14, 15))) == [ev["title"]]
    (n,) = inbox(db, LINA, "calendar_event_rescheduled")
    assert n.title == f"Rescheduled: {ev['title']}" and "(was " in n.message and "20:30 - 21:30 IST" in n.message
    assert f"date={at(14).date()}" in n.link


def test_changing_the_details_is_an_update_that_says_what_changed(db, cal, batch):
    ev = schedule(cal)["event"]
    body = {"eventType": "live_class", "title": ev["title"], "startsAt": ev["startsAt"], "endsAt": ev["endsAt"],
            "location": "Hall B", "meetingUrl": "https://meet.example.com/new"}
    saved = cal().put(f"/lms/calendar/events/{ev['id']}", json=body).json()
    assert saved["notified"] == 4 and saved["event"]["rescheduleCount"] == 0
    (n,) = inbox(db, LINA, "calendar_event_updated")
    assert n.message.endswith("the place and the meeting link changed.")
    assert inbox(db, LINA, "calendar_event_rescheduled") == []


def test_saving_without_a_change_sends_nothing(db, cal, batch):
    ev = schedule(cal)["event"]
    body = {k: ev[k] for k in ("eventType", "title", "startsAt", "endsAt")}
    assert cal().put(f"/lms/calendar/events/{ev['id']}", json=body).json()["notified"] == 0
    assert inbox(db, LINA, "calendar_event_updated") == []


def test_cancelling_keeps_it_on_the_calendar_marked_and_tells_the_learners(db, cal, batch):
    ev = schedule(cal)["event"]
    saved = cal().post(f"/lms/calendar/events/{ev['id']}/cancel", json={"reason": "The trainer is unwell"}).json()
    assert saved["notified"] == 4 and saved["event"]["status"] == "cancelled"
    (item,) = [i for i in calendar(cal, LINA)["items"] if i["source"] == "event"]
    assert item["status"] == "cancelled" and item["cancelReason"] == "The trainer is unwell"
    assert keys(calendar(cal, LINA, includeCancelled=False)) == []
    (n,) = inbox(db, LINA, "calendar_event_cancelled")
    assert n.title == f"Cancelled: {ev['title']}" and n.message.endswith("Reason: The trainer is unwell")
    # a cancelled event is final
    assert cal().post(f"/lms/calendar/events/{ev['id']}/cancel", json={}).status_code == 409
    body = {k: ev[k] for k in ("eventType", "title", "startsAt", "endsAt")}
    assert cal().put(f"/lms/calendar/events/{ev['id']}", json=body).status_code == 409


def test_an_event_that_is_over_cannot_be_cancelled(db, cal, batch):
    ev = schedule(cal)["event"]
    row = db.get(lm.CalendarEvent, ev["id"])
    row.starts_at, row.ends_at = datetime(2020, 1, 1, 9), datetime(2020, 1, 1, 10)
    db.commit()
    assert cal().post(f"/lms/calendar/events/{ev['id']}/cancel", json={}).status_code == 409


def test_no_notification_while_the_type_is_switched_off_but_the_calendar_still_changes(db, cal, batch):
    configure(cal, "calendar_event_scheduled", isEnabled=False)
    saved = schedule(cal)
    assert saved["notified"] == 0 and inbox(db, LINA, "calendar_event_scheduled") == []
    assert keys(calendar(cal, LINA)) == ["Fire drill walkthrough"]


def test_every_change_is_audited(db, cal, batch):
    ev = schedule(cal)["event"]
    cal().post(f"/lms/calendar/events/{ev['id']}/cancel", json={})
    actions = list(db.scalars(select(lm.LmsAuditLog.action).where(lm.LmsAuditLog.entity_type == "calendar_event")))
    assert actions == ["calendar_event_created", "calendar_event_cancelled"]


def test_a_deadline_is_a_moment(cal, batch):
    ev = schedule(cal, eventType="assignment_deadline", title="Case study due", startsAt=iso(at(20, 18)), endsAt=None)["event"]
    assert ev["endsAt"] is None and ev["eventType"] == "assignment_deadline"


# -------------------------------------------------------------------------------------------------- refusals
@pytest.mark.parametrize("change, code, field", [
    ({"startsAt": iso(at(-1))}, 422, "startsAt"),  # in the past
    ({"endsAt": None}, 422, "endsAt"),  # a class needs an end
    ({"endsAt": iso(at(12, 14))}, 422, "endsAt"),  # ends before it starts
    ({"endsAt": iso(at(30, 15))}, 422, "endsAt"),  # longer than 14 days
    ({"eventType": "assignment_deadline"}, 422, "endsAt"),  # a deadline has no end
    ({"eventType": "course_deadline"}, 422, None),  # comes from the batches
    ({"meetingUrl": "javascript:alert(1)"}, 422, None),
    ({"title": "  "}, 422, None),
    ({"courseId": W.spare}, 404, None),  # not this organisation's course
    ({"batchId": "6f1c1b3e-0000-4000-8000-000000000000"}, 404, None),
])
def test_what_cannot_be_scheduled(cal, batch, change, code, field):
    body = {"courseId": W.live, "eventType": "live_class", "title": "Session", "startsAt": iso(at(12, 15)),
            "endsAt": iso(at(12, 16)), **change}
    r = cal().post("/lms/calendar/events", json=body)
    assert r.status_code == code, r.text
    if field:
        assert any(d["loc"][-1] == field for d in r.json()["detail"])


def test_a_batch_of_another_course_is_refused(cal, client):
    other = create_batch(client, [LINA], course=W.tenant_made)["batchId"]
    body = {"courseId": W.live, "batchId": other, "eventType": "live_class", "title": "Session",
            "startsAt": iso(at(12, 15)), "endsAt": iso(at(12, 16))}
    assert cal().post("/lms/calendar/events", json=body).status_code == 404


def test_only_instructors_and_administrators_change_events(cal, batch):
    ev = schedule(cal)["event"]
    learner = cal(LINA, "learning.view")
    body = {"courseId": W.live, "eventType": "live_class", "title": "Mine", "startsAt": iso(at(12, 15)), "endsAt": iso(at(12, 16))}
    assert learner.post("/lms/calendar/events", json=body).status_code == 403
    assert learner.put(f"/lms/calendar/events/{ev['id']}", json=body).status_code == 403
    assert learner.post(f"/lms/calendar/events/{ev['id']}/cancel", json={}).status_code == 403


@pytest.mark.parametrize("params", [
    {"start": iso(at(10)), "end": iso(at(5))},
    {"start": iso(at(0)), "end": iso(at(150))},
])
def test_a_bad_range_is_refused(cal, params):
    assert cal().get("/lms/calendar/events", params=params).status_code == 422


def test_the_visibility_rule():
    sees = calendar_service.sees
    b1, b2 = "b1", "b2"
    assert sees(b1, date(2026, 12, 1), b1, date(2026, 1, 1))  # its own batch, ended or not
    assert not sees(b1, date(2026, 12, 1), b2, None)
    assert sees(None, date(2026, 12, 1), None, None)  # no batch: no end
    assert sees(None, date(2026, 12, 1), b1, date(2026, 12, 1))  # the batch's last day
    assert not sees(None, date(2026, 12, 2), b1, date(2026, 12, 1))
