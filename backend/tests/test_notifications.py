"""Notifications through the real routes and services: who receives what (recipient groups, copies), both channels, the
e-mail outbox, the inbox (read / unread), the configuration API, the scheduler's reminders, announcements and the history."""
from __future__ import annotations

import smtplib
from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app import models as m
from app.core.config import get_settings
from app.schemas.courses import CourseUpdate
from app import models as lm
from app.core.enums import NotificationChannel, NotificationStatus
from app.repositories import batches as batch_repo
from app.schemas.authoring import TenantModuleIn
from app.schemas.learning import QuizSubmitIn
from app.services import authoring, content, learning
from app.services import quiz as quiz_service
from app.services.learning_progress import Evaluation
from app.notifications.services import catalog, delivery, dispatcher, layout, mailer, render, scheduler
from app.setup_db import seed_notification_templates

from .conftest import World as W

ROLE_ADMIN, ROLE_HR = 21, 22
ADMIN, HR, MANAGER, LINA, LIAM = 4001, 4002, 4003, 4011, 4012
ADMIN_PRIVILEGES = (
    "batch.manage", "notification_template.manage", "notification_log.view", "announcement.manage", "content.view",
    "report.reminder.send", "dashboard.view", "report.organization.view",
)
TODAY = date.today()
Q1, Q2 = 960, 961


# ------------------------------------------------------------------------------------------------ fixtures
@pytest.fixture(autouse=True)
def isolated(monkeypatch, Session):
    """Sending and the scheduler open their own sessions: on the test database. No mail server unless a test sets one.
    Batch creation's Postgres advisory lock does not exist in SQLite (one test, one connection: nothing to serialise)."""
    monkeypatch.setattr(delivery, "SessionLocal", Session)
    monkeypatch.setattr(scheduler, "SessionLocal", Session)
    monkeypatch.setattr(get_settings(), "lms_smtp_host", "")
    monkeypatch.setattr(get_settings(), "lms_email_notifications", True)  # the e-mail tests; see the in-app-only test
    monkeypatch.setattr(batch_repo, "lock_batch_creation", lambda db: None)


class FakeSMTP:
    def __init__(self, box):
        self.box = box

    def send_message(self, msg):
        if msg["To"] in self.box.refuse:
            raise smtplib.SMTPRecipientsRefused({msg["To"]: (550, b"no such user")})
        self.box.outbox.append(msg)

    def quit(self):
        pass

    def close(self):
        pass


@pytest.fixture()
def smtp(monkeypatch):
    """A mail server that keeps what it is sent (`outbox`) and refuses the addresses in `refuse`."""
    box = SimpleNamespace(outbox=[], refuse=set())
    monkeypatch.setattr(get_settings(), "lms_smtp_host", "smtp.test")
    monkeypatch.setattr(mailer, "_connect", lambda s: FakeSMTP(box))
    return box


@pytest.fixture()
def people(db, world):
    db.add_all([lm.Role(id=ROLE_ADMIN, code="admin", name="Admin"), lm.Role(id=ROLE_HR, code="hr", name="HR")])

    def user(id_, name, role=1, email=None, manager=None):
        db.add(lm.LmsUser(id=id_, name=name, password_hash="x", role_id=role, email=email,
                          manager_user_id=manager))

    user(ADMIN, "Ada Admin", ROLE_ADMIN, "ada@acme.test")
    user(HR, "Hari HR", ROLE_HR, "hari@acme.test")
    user(MANAGER, "Mona Manager", email="mona@acme.test")
    user(LINA, "Lina", email="lina@acme.test", manager=MANAGER)
    user(LIAM, "Liam", manager=MANAGER)  # no e-mail address
    db.commit()


@pytest.fixture()
def client(admin_client, people):
    """`client(user_id=ADMIN, *privileges)` -> the TestClient signed in as that Acme user."""

    def make(user_id=ADMIN, *privileges):
        return admin_client(*(privileges or ADMIN_PRIVILEGES), user_id=user_id)

    return make


def create_batch(client, users, *, course=W.live, name="Batch A", start=None, end=None, due=None):
    start = start or TODAY + timedelta(days=10)
    body = {"courseId": course, "name": name, "startDate": str(start), "endDate": str(end or start + timedelta(days=30)),
            "userIds": users}
    if due:
        body["dueDate"] = str(due)
    r = client().post("/lms/batches", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def inbox(db, user_id, event=None, active=True):
    db.expire_all()
    q = select(lm.UserNotification).where(lm.UserNotification.user_id == user_id, lm.UserNotification.is_active.is_(active))
    if event:
        q = q.where(lm.UserNotification.event_type == event)
    return list(db.scalars(q.order_by(lm.UserNotification.id)))


def history(db, **where):
    db.expire_all()
    q = select(lm.NotificationLog)
    for k, v in where.items():
        q = q.where(getattr(lm.NotificationLog, k) == v)
    return list(db.scalars(q.order_by(lm.NotificationLog.id)))


def configure(client, event, **body):
    r = client().put(f"/lms/notifications/types/{event}", json=body)
    assert r.status_code == 200, r.text
    return r.json()


# -------------------------------------------------------------------------------------- delivery & recipients
def test_enrolment_notifies_each_learner_in_app_with_a_link_to_their_course(db, client):
    create_batch(client, [LINA, LIAM])
    (n,) = inbox(db, LINA)
    enrollment_id = db.scalar(select(lm.Enrollment.id).where(lm.Enrollment.user_id == LINA))
    assert n.event_type == "course_enrolled" and n.title == "Enrolled in Course C010"
    assert "Batch A" in n.message and n.link == f"/my-learning/{enrollment_id}" and not n.is_read
    assert len(inbox(db, LIAM)) == 1
    assert inbox(db, MANAGER) == [] and inbox(db, ADMIN) == []  # by default only the learner


def test_without_a_mail_server_every_email_is_recorded_as_skipped(db, client):
    create_batch(client, [LINA, LIAM])
    emails = history(db, channel=NotificationChannel.EMAIL)
    assert {e.status for e in emails} == {NotificationStatus.SKIPPED_NOT_CONFIGURED}
    in_app = history(db, channel=NotificationChannel.IN_APP)
    assert len(in_app) == 2 and all(r.status == NotificationStatus.SENT and r.notification_id for r in in_app)


def test_emails_are_sent_after_the_commit(db, client, smtp):
    create_batch(client, [LINA, LIAM])
    (mail,) = smtp.outbox
    assert mail["To"] == "lina@acme.test" and mail["Subject"] == "You are enrolled in Course C010"
    assert "Hello Lina" in mail.get_body(("plain",)).get_content()
    by_user = {r.recipient_user_id: r for r in history(db, channel=NotificationChannel.EMAIL)}
    assert by_user[LINA].status == NotificationStatus.SENT and by_user[LINA].attempts == 1 and by_user[LINA].provider == "smtp"
    assert by_user[LIAM].status == NotificationStatus.SKIPPED_NO_RECIPIENT  # no address: in-app only


def test_reporting_managers_get_a_labelled_copy_for_each_learner(db, client, smtp):
    configure(client, "course_enrolled", recipientGroups=["learner", "reporting_manager"])
    create_batch(client, [LINA, LIAM])
    copies = inbox(db, MANAGER)
    assert sorted(n.title for n in copies) == ["Liam: Enrolled in Course C010", "Lina: Enrolled in Course C010"]
    assert all(n.link is None for n in copies)  # the learner's course page is not theirs to open
    manager_mails = [mm for mm in smtp.outbox if mm["To"] == "mona@acme.test"]
    assert len(manager_mails) == 2
    assert "copy of a notification sent to" in manager_mails[0].get_body(("html",)).get_content()


def test_admin_and_hr_copies_but_none_for_whoever_caused_the_event(db, client):
    groups = configure(client, "assignment_submitted", recipientGroups=["hr", "learner", "admin"])["recipientGroups"]
    assert groups == ["learner", "admin", "hr"]  # stored in a stable order
    out = dispatcher.notify(db, dispatcher.Notice(
        catalog.E.ASSIGNMENT_SUBMITTED, [dispatcher.Learner(LINA)], {"course_name": "C", "result": "Passed"},
        actor_id=ADMIN,
    ))
    db.commit()
    assert out.recipients == 2  # Lina and HR; the admin caused it
    assert [n.title for n in inbox(db, HR)] == ["Lina: Assessment submitted: Passed"]
    assert inbox(db, ADMIN) == []


def test_a_switched_off_type_or_channel_sends_nothing(db, client):
    configure(client, "course_enrolled", isEnabled=False)
    create_batch(client, [LINA])
    assert inbox(db, LINA) == [] and history(db) == []
    configure(client, "course_enrolled", isEnabled=True, inappEnabled=False)
    create_batch(client, [LIAM], name="Batch B")
    assert inbox(db, LIAM) == [] and [r.channel for r in history(db)] == [NotificationChannel.EMAIL]


def test_a_notification_failure_never_undoes_the_event(db, client, monkeypatch):
    def broken(*a, **kw):
        raise RuntimeError("boom")

    monkeypatch.setattr(dispatcher, "_queue", broken)
    create_batch(client, [LINA])
    assert db.scalar(select(lm.Enrollment.id).where(lm.Enrollment.user_id == LINA)) is not None
    assert inbox(db, LINA) == []


# ------------------------------------------------------------------------------------------------- inbox
def test_inbox_lists_newest_first_with_filters_and_the_unread_count(db, client):
    create_batch(client, [LINA], name="Batch A")
    create_batch(client, [LINA], course=W.tenant_made, name="Batch B")
    me = client(LINA, "none")
    body = me.get("/lms/notifications/me").json()
    assert body["total"] == 2 and body["unreadCount"] == 2
    assert [i["title"] for i in body["items"]] == ["Enrolled in Course C011", "Enrolled in Course C010"]
    assert body["items"][0]["eventName"] == "Course Enrollment"
    assert me.get("/lms/notifications/me/unread-count").json() == {"unreadCount": 2}
    assert me.get("/lms/notifications/me", params={"status": "read"}).json()["total"] == 0
    assert me.get("/lms/notifications/me", params={"eventType": "course_updated"}).json()["total"] == 0


def test_mark_read_and_unread_one_or_all(db, client):
    create_batch(client, [LINA], name="Batch A")
    create_batch(client, [LINA], course=W.tenant_made, name="Batch B")
    first, _ = (n.id for n in inbox(db, LINA))
    me = client(LINA, "none")
    r = me.patch(f"/lms/notifications/me/{first}", json={"isRead": True})
    assert r.status_code == 200 and r.json()["isRead"] and r.json()["readAt"]
    assert me.get("/lms/notifications/me", params={"status": "unread"}).json()["total"] == 1
    assert me.patch(f"/lms/notifications/me/{first}", json={"isRead": False}).json()["readAt"] is None
    assert me.post("/lms/notifications/me/read-all").json() == {"updated": 2, "unreadCount": 0}
    assert me.post("/lms/notifications/me/read-all").json() == {"updated": 0, "unreadCount": 0}


def test_dismissed_and_other_peoples_notifications(db, client):
    create_batch(client, [LINA, LIAM])
    (lina_n,) = inbox(db, LINA)
    liam = client(LIAM, "none")
    assert liam.patch(f"/lms/notifications/me/{lina_n.id}", json={"isRead": True}).status_code == 404
    assert liam.delete(f"/lms/notifications/me/{lina_n.id}").status_code == 404
    assert liam.post("/lms/notifications/me/read-all").json() == {"updated": 1, "unreadCount": 0}  # his own only
    lina = client(LINA, "none")
    assert lina.get("/lms/notifications/me/unread-count").json() == {"unreadCount": 1}
    assert lina.delete(f"/lms/notifications/me/{lina_n.id}").status_code == 204
    assert lina.get("/lms/notifications/me").json()["total"] == 0
    assert len(history(db, recipient_user_id=LINA, channel=NotificationChannel.IN_APP)) == 1  # the history keeps it


# ------------------------------------------------------------------------------------------ configuration
def test_the_configuration_lists_every_type_with_its_defaults(client):
    body = client().get("/lms/notifications/types").json()
    by_type = {t["eventType"]: t for t in body["types"]}
    assert set(by_type) == {e.value for e in catalog.E}
    assert body["emailConfigured"] is False and len(body["recipientGroups"]) == 4
    assert by_type["class_upcoming"]["supportsReminders"] and by_type["class_upcoming"]["reminderDays"] == [3, 1]
    assert by_type["course_enrolled"]["reminderDays"] == [] and not by_type["course_enrolled"]["isCustomized"]
    assert by_type["certificate_issued"]["allowedRecipientGroups"] == ["learner", "reporting_manager", "admin", "hr"]


def test_a_partial_update_keeps_the_rest_and_reset_restores_the_defaults(db, client):
    out = configure(client, "assessment_deadline", reminderDays=[1, 14, 3], inappTitle="Due {{ when }}!")
    assert out["reminderDays"] == [14, 3, 1] and out["inappTitle"] == "Due {{ when }}!" and out["isCustomized"]
    assert out["subject"] == catalog.SPECS[catalog.E.ASSESSMENT_DEADLINE].subject  # untouched
    listed = {t["eventType"]: t for t in client().get("/lms/notifications/types").json()["types"]}
    assert listed["assessment_deadline"]["reminderDays"] == [14, 3, 1]
    reset = client().post("/lms/notifications/types/assessment_deadline/reset").json()
    assert reset["reminderDays"] == [7, 3, 1] and not reset["isCustomized"]


@pytest.mark.parametrize("event, body, message", [
    ("course_updated", {"recipientGroups": ["learner", "admin"]}, "cannot be sent to: admin"),
    ("course_enrolled", {"recipientGroups": []}, "at least one recipient group"),
    ("course_enrolled", {"reminderDays": [3]}, "not a reminder"),
    ("class_upcoming", {"reminderDays": []}, "at least one reminder day"),
    ("course_enrolled", {"subject": "Hi {{ password }}"}, "Unknown variable 'password'"),
    ("course_enrolled", {"bodyHtml": "<p>x</p><script>alert(1)</script>"}, "disallowed HTML"),
    ("course_enrolled", {"inappTitle": "Line one\nline two"}, "plain text on one line"),
    ("class_upcoming", {"reminderDays": [100]}, "between 0 and 90"),
    ("class_upcoming", {"reminderDays": [3, 3]}, "must not repeat"),
])
def test_invalid_configuration_is_refused(client, event, body, message):
    r = client().put(f"/lms/notifications/types/{event}", json=body)
    assert r.status_code == 422 and message in r.text


def test_unknown_types_and_missing_privileges(client):
    assert client().put("/lms/notifications/types/no_such_type", json={}).status_code == 422
    assert client(ADMIN, "notification_log.view").get("/lms/notifications/types").status_code == 403
    assert client(ADMIN, "notification_template.manage").get("/lms/notifications/logs").status_code == 403
    assert client(LINA, "none").get("/lms/notifications/me").status_code == 200  # everyone has an inbox


def test_preview_renders_sample_values_and_escapes_them_in_the_email(client):
    r = client().post("/lms/notifications/types/course_announcement/preview", json={})
    body = r.json()
    assert body["subject"] == "Workplace Safety Essentials: Live session moved to Friday"
    assert "Friday at 3 pm.<br>The meeting link" in body["html"] and "Acme" not in body["subject"]
    custom = client().post(
        "/lms/notifications/types/course_announcement/preview", json={"inappTitle": "{{ tenant_name }}: {{ posted_by }}"}
    ).json()
    assert custom["inappTitle"] == "Sagarsoft: Training Team"  # the organisation's name


def test_a_test_send_reaches_your_inbox_and_mailbox(db, client, smtp):
    body = client().post("/lms/notifications/types/certificate_issued/test").json()
    assert body == {"inApp": True, "emailStatus": "sent", "emailError": None, "toAddr": "ada@acme.test"}
    (n,) = inbox(db, ADMIN)
    assert n.title == "[Test] Certificate issued: Workplace Safety Essentials"
    assert smtp.outbox[0]["Subject"] == "[Test] Certificate issued: Workplace Safety Essentials"


def test_seeded_default_rows_can_be_customised_and_the_new_subject_is_sent(db, client):
    assert seed_notification_templates(db) == [e.value for e in catalog.E]
    db.commit()
    assert seed_notification_templates(db) == []  # idempotent
    types = client().get("/lms/notifications/types").json()["types"]
    assert all(t["templateId"] and not t["isCustomized"] for t in types)
    out = configure(client, "course_enrolled", subject="Welcome to {{ course_name }}", bodyHtml="<p>Hi {{ learner_name }}</p>")
    assert out["isCustomized"] and out["subject"] == "Welcome to {{ course_name }}"
    assert out["inappTitle"] == catalog.SPECS[catalog.E.COURSE_ENROLLED].inapp_title
    create_batch(client, [LINA])
    assert history(db, channel=NotificationChannel.EMAIL)[0].subject == "Welcome to Course C010"


# -------------------------------------------------------------------------------------------------- events
@pytest.fixture()
def quiz(db, world, monkeypatch):
    """Two final-assessment questions on the live course (and SQLite stand-ins for Postgres' bool_or)."""
    db.add_all([
        m.QuizQuestion(id=Q1, course_id=world.live, text="A?", options=["A", "B"], correct_index=0),
        m.QuizQuestion(id=Q2, course_id=world.live, text="B?", options=["A", "B"], correct_index=1),
    ])
    db.commit()

    def attempts(db, enrollment_id):
        return db.execute(select(lm.QuizAttempt.passed, lm.QuizAttempt.score_pct).where(
            lm.QuizAttempt.enrollment_id == enrollment_id, lm.QuizAttempt.module_id.is_(None))).all()

    monkeypatch.setattr(quiz_service.repo, "final_attempt_summary",
                        lambda db, e: (len(attempts(db, e)), any(p for p, _ in attempts(db, e))))
    monkeypatch.setattr(quiz_service.repo, "best_final_attempt",
                        lambda db, e: (any(p for p, _ in attempts(db, e)), max((float(s) for _, s in attempts(db, e)), default=None)))


def test_an_assessment_submission_tells_the_learner_the_result(db, learner, quiz, people):
    ctx = learner(W.learner_a)
    learning.submit_quiz(ctx, None, None, W.enr_a, QuizSubmitIn(answers={str(Q1): 1, str(Q2): 0}))
    (n,) = inbox(db, W.learner_a, "assignment_submitted")
    assert n.title == "Assessment submitted: Not passed" and "you scored 0% (pass mark" in n.message
    assert inbox(db, W.learner_a, "certificate_issued") == []


def test_completing_a_course_announces_the_certificate(db, learner, quiz, people, monkeypatch):
    cert = SimpleNamespace(id=77, number="ACME-0001-202612-000077", valid_until=None)
    monkeypatch.setattr(content.lp, "evaluate", lambda db, e, c, u: Evaluation("completed", 100, True, cert, True))
    learning.submit_quiz(learner(W.learner_a), None, None, W.enr_a, QuizSubmitIn(answers={str(Q1): 0, str(Q2): 1}))
    assert [n.title for n in inbox(db, W.learner_a, "assignment_submitted")] == ["Assessment submitted: Passed"]
    (n,) = inbox(db, W.learner_a, "certificate_issued")
    assert n.title == "Certificate issued: Course C010" and "ACME-0001-202612-000077" in n.message


def test_a_course_update_reaches_its_learners_at_most_once_a_day(db, client, learner):
    create_batch(client, [LINA, LIAM], course=W.tenant_made)
    ctx = learner(ADMIN)
    ctx._privileges = {"course.approve"}
    authoring.create_module(ctx, None, W.tenant_made, TenantModuleIn(title="Fire Safety"))
    authoring.create_module(ctx, None, W.tenant_made, TenantModuleIn(title="First Aid"))
    for uid in (LINA, LIAM):
        (n,) = inbox(db, uid, "course_updated")
        assert n.title == "Course C011 was updated" and n.message == "new module added: Fire Safety."
    assert inbox(db, ADMIN, "course_updated") == []


def test_only_changes_learners_see_count_as_a_course_update(db, client, learner):
    create_batch(client, [LINA], course=W.tenant_made)
    ctx = learner(ADMIN)
    ctx._privileges = {"course.approve"}
    authoring.update_course(ctx, None, W.tenant_made, CourseUpdate(cert_valid_months=12))
    assert inbox(db, LINA, "course_updated") == []
    authoring.update_course(ctx, None, W.tenant_made, CourseUpdate(description="Now with a practical exam"))
    (n,) = inbox(db, LINA, "course_updated")
    assert n.message == "the course details were updated."


def test_training_reminders_from_the_reports(db, client):
    create_batch(client, [LINA, LIAM])
    r = client().post("/lms/reports/reminders", json={"courseId": W.live})
    assert r.status_code == 200 and r.json()["queued"] == 3  # Lina, Liam and Ann (Bob has completed it)
    (n,) = inbox(db, LINA, "training_reminder")
    assert n.title == "Reminder: Course C010"


# ----------------------------------------------------------------------------------------------- scheduler
def test_upcoming_class_reminders_follow_the_intervals_and_go_out_once(db, client):
    start = TODAY + timedelta(days=3)
    create_batch(client, [LINA], start=start)

    def sent():
        return [n.title for n in inbox(db, LINA, "class_upcoming")]

    scheduler.run_scheduled_notifications(TODAY + timedelta(days=-2))  # 5 days ahead: no interval yet
    assert sent() == []
    assert scheduler.run_scheduled_notifications(TODAY)["class_upcoming"] == 1
    assert "class_upcoming" not in scheduler.run_scheduled_notifications(TODAY)  # again: nothing new
    scheduler.run_scheduled_notifications(TODAY + timedelta(days=1))  # 2 days left: still the 3-day reminder
    assert sent() == ["Course C010 starts in 3 days"]
    scheduler.run_scheduled_notifications(TODAY + timedelta(days=2))
    assert sent() == ["Course C010 starts in 3 days", "Course C010 starts tomorrow"]
    scheduler.run_scheduled_notifications(start)  # the 1-day reminder was sent: nothing on the day itself
    assert len(sent()) == 2


def test_assessment_deadline_reminders_skip_learners_who_passed(db, client, quiz):
    create_batch(client, [LINA, LIAM], start=TODAY - timedelta(days=1), end=TODAY + timedelta(days=30),
                 due=TODAY + timedelta(days=6))
    liam_enrollment = db.scalar(select(lm.Enrollment.id).where(lm.Enrollment.user_id == LIAM))
    db.add(lm.QuizAttempt(enrollment_id=liam_enrollment, attempt_no=1, score_pct=100, total_marks=2,
                          scored_marks=2, passed=True, question_ids=[Q1, Q2], answers={}))
    db.commit()
    totals = scheduler.run_scheduled_notifications(TODAY)
    assert totals["assessment_deadline"] == 1
    (n,) = inbox(db, LINA, "assessment_deadline")
    assert n.title == "Assessment due in 6 days"
    assert inbox(db, LIAM, "assessment_deadline") == []
    assert inbox(db, LINA, "class_upcoming") == []  # that batch has already started


def test_interrupted_emails_are_resent_and_given_up_after_the_last_attempt(db, people, smtp):
    old = scheduler.utcnow() - timedelta(hours=1)
    ctx = {"learner_name": "Lina", "course_name": "C", "recipient_name": "Lina"}

    def pending(attempts):
        row = lm.NotificationLog(
            event_type="training_reminder", template_key="training_reminder",
            channel=NotificationChannel.EMAIL, recipient_user_id=LINA, to_addrs="lina@acme.test", subject="Reminder: C",
            status=NotificationStatus.PENDING, context=ctx, attempts=attempts, modified_at=old,
        )
        db.add(row)
        db.commit()
        return row.id

    retry, given_up = pending(1), pending(get_settings().lms_notification_email_max_attempts)
    assert scheduler.resend_interrupted() == {"sent": 1}
    db.expire_all()
    assert db.get(lm.NotificationLog, retry).status == NotificationStatus.SENT
    assert db.get(lm.NotificationLog, given_up).status == NotificationStatus.FAILED
    assert "Your training <b>C</b>" in smtp.outbox[0].get_body(("html",)).get_content()

    # every mail sits in the branded frame, with the logo attached inline (not linked: mail programs block that)
    msg = smtp.outbox[0]
    page = msg.get_body(("html",)).get_content()
    assert 'src="cid:brand-logo"' in page and "This is an automated message from" in page
    assert "Reminder: C</h1>" in page and "TRAINING REMINDER" in page  # the subject on the colour band, the type
    logo = next(p for p in msg.walk() if p.get("Content-ID") == "<brand-logo>")
    assert logo.get_content_type().startswith("image/") and logo.get_content()
    text = msg.get_body(("plain",)).get_content()
    assert "Your training C is still pending." in text and "Course: C" in text and "<" not in text


# ------------------------------------------------------------------------------------------- announcements
def test_an_announcement_reaches_the_course_learners_and_can_be_withdrawn(db, client, smtp):
    create_batch(client, [LINA, LIAM])
    r = client().post("/lms/announcements", json={
        "courseId": W.live, "title": "Room change", "message": "Room <b>4</b> from Monday.\nBring your badge.",
    })
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["recipientCount"] == 4 and body["postedByName"] == "Ada Admin"  # Lina, Liam, Ann and Bob
    (n,) = inbox(db, LINA, "course_announcement")
    assert n.title == "Room change" and n.message == "Course C010: Room <b>4</b> from Monday.\nBring your badge."
    html = next(mm for mm in smtp.outbox if mm["To"] == "lina@acme.test" and "Room change" in mm["Subject"])
    assert "Room &lt;b&gt;4&lt;/b&gt; from Monday.<br>Bring your badge." in html.get_body(("html",)).get_content()

    assert client().get("/lms/announcements", params={"courseId": W.live}).json()["total"] == 1
    assert client().delete(f"/lms/announcements/{body['id']}").status_code == 204
    assert inbox(db, LINA, "course_announcement") == []
    assert client().get("/lms/announcements").json()["total"] == 0
    listed = client().get("/lms/announcements", params={"includeWithdrawn": True}).json()["items"]
    assert [a["isActive"] for a in listed] == [False]


def test_an_announcement_to_one_batch(db, client):
    batch = create_batch(client, [LINA])["batchId"]
    r = client().post("/lms/announcements", json={"courseId": W.live, "batchId": batch, "title": "Batch only", "message": "Hi"})
    assert r.json()["recipientCount"] == 1 and r.json()["batchName"] == "Batch A"
    assert len(inbox(db, LINA, "course_announcement")) == 1 and inbox(db, W.learner_a, "course_announcement") == []


@pytest.mark.parametrize("body, code", [
    ({"courseId": 99999, "title": "Hello", "message": "x"}, 404),  # no such course
    ({"courseId": W.live, "batchId": "6f1c1b3e-0000-4000-8000-000000000000", "title": "Hello", "message": "x"}, 404),
    ({"courseId": W.tenant_made, "title": "Hello", "message": "x"}, 422),  # nobody is taking it
    ({"courseId": W.live, "title": "  ", "message": "x"}, 422),
])
def test_announcement_errors(client, body, code):
    assert client().post("/lms/announcements", json=body).status_code == code


def test_no_announcement_while_the_type_is_switched_off_or_without_the_privilege(client):
    configure(client, "course_announcement", isEnabled=False)
    body = {"courseId": W.live, "title": "Hello", "message": "x"}
    assert client().post("/lms/announcements", json=body).status_code == 409
    assert client(ADMIN, "batch.manage").post("/lms/announcements", json=body).status_code == 403


def _post(client, **body):
    body.setdefault("title", "Holiday on Friday")
    body.setdefault("message", "The office is closed.")
    return client().post("/lms/announcements", json=body)


def _everyone_but_the_poster(db):
    return {u.id for u in db.scalars(select(lm.LmsUser).where(lm.LmsUser.is_active.is_(True)))} - {ADMIN}


def test_an_announcement_to_everyone_skips_the_poster(db, client):
    r = _post(client, audienceType="all")
    assert r.status_code == 201, r.text
    body = r.json()
    everyone = _everyone_but_the_poster(db)
    assert body["recipientCount"] == len(everyone) and body["audienceType"] == "all" and body["audienceLabel"] == "Everyone"
    assert body["courseId"] is None and body["courseName"] is None
    assert len(inbox(db, LINA, "course_announcement")) == 1 and inbox(db, HR, "course_announcement")
    assert inbox(db, ADMIN, "course_announcement") == []
    (n,) = inbox(db, LINA, "course_announcement")
    assert n.link == "/notifications" and n.message == "Everyone: The office is closed."


def test_an_announcement_to_roles_and_to_a_department_or_location(db, client):
    assert _post(client, audienceType="roles", roles=["hr"]).json()["recipientCount"] == 1
    assert len(inbox(db, HR, "course_announcement")) == 1 and inbox(db, LINA, "course_announcement") == []

    lina = db.get(lm.LmsUser, LINA)
    lina.department, lina.location = "Sales", "Pune"
    db.get(lm.LmsUser, LIAM).department = "Sales"
    db.commit()
    r = _post(client, audienceType="all", departments=["Sales"], locations=["Pune"]).json()
    assert r["recipientCount"] == 1 and r["audienceLabel"] == "Everyone · Sales · Pune"
    assert r["audience"] == {"roles": [], "departments": ["Sales"], "locations": ["Pune"], "userIds": []}
    r = _post(client, audienceType="roles", roles=["learner"], departments=["Sales"]).json()
    assert r["recipientCount"] == 2 and r["audienceLabel"] == "Learner · Sales"


def test_an_announcement_to_chosen_people_and_an_important_one(db, client):
    r = _post(client, audienceType="people", userIds=[LINA, LINA, 999999], priority="important")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["recipientCount"] == 1 and body["audienceLabel"] == "Lina" and body["priority"] == "important"
    (n,) = inbox(db, LINA, "course_announcement")
    assert n.title == "Important: Holiday on Friday"
    assert client().get("/lms/announcements", params={"audienceType": "people"}).json()["total"] == 1
    assert client().get("/lms/announcements", params={"audienceType": "roles"}).json()["total"] == 0


@pytest.mark.parametrize("body, code", [
    ({"audienceType": "roles", "roles": []}, 422),
    ({"audienceType": "roles", "roles": ["wizard"]}, 422),  # no such role
    ({"audienceType": "roles", "roles": ["hr"], "locations": ["Nowhere"]}, 422),  # nobody matches
    ({"audienceType": "people", "userIds": []}, 422),
    ({"audienceType": "people", "userIds": [999999]}, 422),
    ({"audienceType": "course"}, 422),  # no course chosen
    ({"audienceType": "everybody"}, 422),
])
def test_audience_errors(client, body, code):
    assert _post(client, **body).status_code == code


def test_the_preview_counts_the_audience_and_says_how_they_are_told(db, client):
    r = client().post("/lms/announcements/audience-preview", json={"audienceType": "roles", "roles": ["hr", "admin"]})
    body = r.json()
    assert r.status_code == 200 and body["count"] == 1 and body["sample"] == ["Hari HR"] and body["label"] == "HR, Admin"
    assert body["enabled"] is True and body["inApp"] is True and body["email"] is False  # no mail account in this test
    empty = client().post("/lms/announcements/audience-preview", json={"audienceType": "people", "userIds": [999999]}).json()
    assert empty["count"] == 0 and empty["sample"] == []
    configure(client, "course_announcement", isEnabled=False)
    assert client().post("/lms/announcements/audience-preview", json={"audienceType": "all"}).json()["enabled"] is False


def test_the_audience_options_and_the_people_search(db, client):
    lina = db.get(lm.LmsUser, LINA)
    lina.department, lina.location = "Sales", "Pune"
    db.commit()
    options = client().get("/lms/announcements/audience-options").json()
    assert options["everyone"] == len(_everyone_but_the_poster(db)) + 1
    assert {"code": "hr", "name": "HR", "count": 1} in options["roles"]
    assert options["departments"] == [{"name": "Sales", "count": 1}] and options["locations"] == [{"name": "Pune", "count": 1}]

    found = client().get("/lms/announcements/people", params={"q": "LIN"}).json()
    assert [p["name"] for p in found] == ["Lina"] and found[0]["email"] == "lina@acme.test" and found[0]["department"] == "Sales"
    assert len(client().get("/lms/announcements/people").json()) >= 5
    for path in ("audience-options", "people"):
        assert client(ADMIN, "batch.manage").get(f"/lms/announcements/{path}").status_code == 403


# ------------------------------------------------------------------------------------------------- history
def test_the_history_shows_recipient_type_date_status_and_read_state(db, client):
    create_batch(client, [LINA, LIAM])
    client(LINA, "none").post("/lms/notifications/me/read-all")
    logs = client().get("/lms/notifications/logs", params={"channel": "in_app"}).json()
    assert logs["total"] == 2
    by_name = {i["recipientName"]: i for i in logs["items"]}
    assert by_name["Lina"]["readAt"] and by_name["Liam"]["readAt"] is None
    assert by_name["Lina"]["eventName"] == "Course Enrollment" and by_name["Lina"]["status"] == "sent"
    assert client().get("/lms/notifications/logs", params={"q": "lina"}).json()["total"] == 2  # both channels
    assert client().get("/lms/notifications/logs", params={"status": "skipped_not_configured"}).json()["total"] == 2
    summary = client().get("/lms/notifications/logs/summary").json()
    assert {k: summary[k] for k in ("total", "sent", "skipped", "failed", "inAppRead", "inAppUnread")} == {
        "total": 4, "sent": 2, "skipped": 2, "failed": 0, "inAppRead": 1, "inAppUnread": 1,
    }
    bad = client().get("/lms/notifications/logs", params={"dateFrom": "2026-12-10", "dateTo": "2026-12-01"})
    assert bad.status_code == 422


def test_the_history_exports_as_csv(client):
    create_batch(client, [LINA])
    r = client().get("/lms/notifications/logs/export", params={"format": "csv"})
    assert r.status_code == 200
    text = r.content.decode("utf-8-sig")
    assert "Sent At" in text and "Course Enrollment" in text and "Skipped (e-mail not set up)" in text


def test_a_failed_email_can_be_resent(db, client, smtp):
    smtp.refuse.add("lina@acme.test")
    create_batch(client, [LINA])
    (failed,) = history(db, channel=NotificationChannel.EMAIL)
    assert failed.status == NotificationStatus.FAILED and failed.error_message == "SMTPRecipientsRefused"
    item = next(i for i in client().get("/lms/notifications/logs").json()["items"] if i["id"] == failed.id)
    assert item["canResend"] is True
    smtp.refuse.clear()
    r = client().post(f"/lms/notifications/logs/{failed.id}/resend")
    assert r.status_code == 200 and r.json()["status"] == "pending"
    db.expire_all()
    assert db.get(lm.NotificationLog, failed.id).status == NotificationStatus.SENT  # sent after the response
    assert client().post(f"/lms/notifications/logs/{failed.id}/resend").status_code == 409  # already sent
    in_app = history(db, channel=NotificationChannel.IN_APP)[0]
    assert client().post(f"/lms/notifications/logs/{in_app.id}/resend").status_code == 409


# ---------------------------------------------------------------------------------------------- the pieces
@pytest.mark.parametrize("days_left, intervals, bucket", [
    (10, (7, 3, 1), None), (7, (7, 3, 1), 7), (5, (7, 3, 1), 7), (3, (7, 3, 1), 3), (2, (7, 3, 1), 3), (1, (7, 3, 1), 1),
    (0, (7, 3, 1), 1), (0, (3, 0), 0), (-1, (7, 3, 1), None), (4, (), None),
])
def test_reminder_bucket(days_left, intervals, bucket):
    assert catalog.reminder_bucket(days_left, intervals) == bucket


def test_when_text():
    assert [catalog.when_text(d) for d in (0, 1, 5)] == ["today", "tomorrow", "in 5 days"]


def test_rendering_is_a_plain_substitution():
    values = {"course_name": "<i>A & B</i>", "learner_name": "{{ tenant_name }}"}
    assert render.render("{{course_name}} / {{ learner_name }}", values, escape=True) == "&lt;i&gt;A &amp; B&lt;/i&gt; / {{ tenant_name }}"
    assert render.render("{{ course_name }}", values, escape=False) == "<i>A & B</i>"
    assert render.render("{{ missing }}", values, escape=False) == ""
    assert render.plain_text("<p>Hello <b>Ann</b>,</p><p>A &amp; B<br>next</p>") == "Hello Ann,\nA & B\nnext"


def test_every_built_in_text_uses_only_its_own_placeholders():
    for spec in catalog.SPECS.values():
        render.validate(spec.event.value, subject=spec.subject, body_html=spec.body_html, inapp_title=spec.inapp_title,
                        inapp_body=spec.inapp_body)
        assert set(spec.recipient_groups) <= set(spec.allowed_groups)
        assert set(spec.placeholders) <= set(catalog.SAMPLE)


# ------------------------------------------------------------------------------------------- in-app only
def test_with_email_notifications_off_nothing_goes_by_email(db, client, smtp, monkeypatch):
    """KANVAS_LMS_EMAIL_NOTIFICATIONS off (the default): in-app only, even with a mail server and e-mail chosen."""
    monkeypatch.setattr(get_settings(), "lms_email_notifications", False)
    c = client()
    config = c.get("/lms/notifications/types").json()
    assert config["emailNotifications"] is False
    body = c.post("/lms/notifications/types/certificate_issued/test").json()
    assert body == {"inApp": True, "emailStatus": "disabled", "emailError": None, "toAddr": None}
    assert smtp.outbox == []
    logs = db.scalars(select(lm.NotificationLog)).all()
    assert {r.channel for r in logs} == {NotificationChannel.IN_APP}

    create_batch(client, [LINA, LIAM])  # an enrolment: both learners get it in-app, nobody by e-mail
    assert smtp.outbox == []
    assert history(db, channel=NotificationChannel.EMAIL) == []
    assert {r.recipient_user_id for r in history(db, channel=NotificationChannel.IN_APP)} >= {LINA, LIAM}
    assert client().post(f"/lms/notifications/logs/{logs[0].id}/resend").status_code == 409


# ------------------------------------------------------------------------------------------- links in e-mails
def test_an_email_links_to_the_page_it_is_about():
    brand = layout.EmailBrand(
        name="Acme", primary="#1b2039", logo=b"x", logo_mime="image/png", app_url="https://lms.acme.test/",
    )
    mail = delivery.branded_mail(1, "a@acme.test", "S", "<p>Hi</p>", brand, title="S", label="L", path="/my-learning/7")
    assert mail.body_text.count("View Course: https://lms.acme.test/my-learning/7?ref=email") == 1
    assert 'href="https://lms.acme.test/my-learning/7?ref=email"' in mail.body_html and "Or copy this link:" in mail.body_html
    # the calendar page is switched off in the web app
    assert layout.page_of(brand, "/calendar?date=2026-12-08&event=1") == (
        "https://lms.acme.test/my-learning?ref=email", "View My Learning",
    )
    assert layout.page_of(brand) == ("https://lms.acme.test", "Open Acme")


def test_addresses_written_in_an_email_are_clickable():
    body = delivery.email_body(
        '<p>{{ event_details }}</p><p><a href="{{ meeting_link }}">Join</a></p>',
        {"event_details": 'Join online: https://meet.test/a?x=1&y=2.\n"https://b.test"', "meeting_link": "https://c.test"},
    )
    assert 'href="https://meet.test/a?x=1&amp;y=2"' in body and "</a>.<br>" in body
    assert 'href="https://b.test"' in body and "&quot;<a" in body
    assert '<a href="https://c.test">Join</a>' in body
