"""Employee Training History (FR-04): the list of employees with their training totals, one employee's full record, the
exports (audited), and who may see them. World: Acme has Ann (one course in progress, plus a removed enrolment that
must not count) and Bob (the same course completed); Beta's Cat must never appear to Acme."""
from __future__ import annotations

import io
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from openpyxl import load_workbook

from app import models as m
from app import models as lm
from app.core.enums import EnrollmentStatus

BASE = "/lms/reports/employee-history"
VIEW = "report.employee_history.view"


@pytest.fixture()
def history(admin_client):
    """A client holding the history privilege (and any others given)."""
    return lambda *extra: admin_client(VIEW, *extra)


@pytest.fixture()
def bob_done(db, world):
    """Bob passed the final assessment at 85% and holds a certificate that has run out; the course lasts 2.5 hours."""
    db.get(m.Course, world.live).duration_hours = 2.5
    enr = db.get(lm.Enrollment, world.enr_b)
    enr.completed_at = datetime(2026, 11, 2, 10, 0)
    db.add(lm.QuizAttempt(
        tenant_id=world.acme, enrollment_id=world.enr_b, module_id=None, attempt_no=1, score_pct=Decimal("85"),
        total_marks=20, scored_marks=17, passed=True, question_ids=[], answers={},
    ))
    db.add(lm.LmsCertificate(
        id=700, tenant_id=world.acme, enrollment_id=world.enr_b, user_id=world.learner_b, course_id=world.live,
        number="KAN-ACME-1-202611-700", learner_name="Bob", course_name="Course C010", certificate_templates_id=1,
        score=Decimal("85"), valid_until=date.today() - timedelta(days=1),
    ))
    db.commit()


# ------------------------------------------------------------------------------------------------- access
def test_the_report_needs_its_privilege(admin_client, world):
    client = admin_client("report.completion.view")
    assert client.get(BASE).status_code == 403
    assert client.get(f"{BASE}/{world.learner_b}").status_code == 403


def test_exports_also_need_the_export_privilege(history, world):
    client = history()
    assert client.get(f"{BASE}/export").status_code == 403
    assert client.get(f"{BASE}/{world.learner_b}/export").status_code == 403


def test_another_organisations_employee_is_not_found(history, world):
    assert history().get(f"{BASE}/{world.learner_c}").status_code == 404
    assert history("report.export").get(f"{BASE}/{world.learner_c}/export").status_code == 404


# ----------------------------------------------------------------------------------------------------- the list
def test_the_list_shows_the_organisations_employees_with_their_totals(history, world, bob_done):
    body = history().get(BASE).json()
    rows = {r["name"]: r for r in body["items"]}

    assert set(rows) == {"Ann", "Bob"}  # Cat is Beta's
    assert (rows["Ann"]["trainings"], rows["Ann"]["completed"], rows["Ann"]["inProgress"]) == (1, 0, 1)  # removed one left out
    assert (rows["Bob"]["trainings"], rows["Bob"]["completed"], rows["Bob"]["completionRate"]) == (1, 1, 100)
    assert rows["Bob"]["trainingHours"] == 2.5 and rows["Ann"]["trainingHours"] == 0  # hours of completed courses only
    assert rows["Bob"]["certificates"] == 1
    assert rows["Bob"]["lastCompletedAt"] == "2026-11-02T10:00:00Z"
    assert body["summary"] == {
        "employees": 2, "withTraining": 2, "trainings": 2, "completed": 1, "trainingHours": 2.5, "certificates": 1,
    }


def test_former_employees_keep_their_history(db, history, world):
    db.get(lm.LmsUser, world.learner_b).is_active = False
    db.commit()
    client = history()

    assert [r["name"] for r in client.get(BASE, params={"state": "active"}).json()["items"]] == ["Ann"]
    former = client.get(BASE, params={"state": "inactive"}).json()["items"]
    assert [(r["name"], r["isActive"], r["completed"]) for r in former] == [("Bob", False, 1)]
    assert client.get(f"{BASE}/{world.learner_b}").json()["employee"]["isActive"] is False


def test_the_list_is_searched_and_filtered_by_place(db, history, world):
    ann = db.get(lm.LmsUser, world.learner_a)
    ann.employee_code, ann.department, ann.location = "EMP042", "Finance", "Hyderabad"
    db.commit()
    client = history()

    assert [r["name"] for r in client.get(BASE, params={"q": "emp04"}).json()["items"]] == ["Ann"]
    assert [r["name"] for r in client.get(BASE, params={"department": "Finance"}).json()["items"]] == ["Ann"]
    assert client.get(BASE, params={"location": "Pune"}).json()["total"] == 0
    assert client.get(f"{BASE}/filters").json() == {"locations": ["Hyderabad"], "departments": ["Finance"]}


def test_the_period_counts_trainings_enrolled_in_it(db, history, world):
    db.get(lm.Enrollment, world.enr_b).created_at = datetime(2025, 1, 10)
    db.commit()
    rows = {r["name"]: r for r in history().get(BASE, params={"dateFrom": "2026-01-01"}).json()["items"]}
    assert rows["Bob"]["trainings"] == 0 and rows["Ann"]["trainings"] == 1


# ------------------------------------------------------------------------------------------- one employee
def test_an_employees_record_has_every_training_and_its_outcome(history, world, bob_done):
    rec = history().get(f"{BASE}/{world.learner_b}").json()

    assert rec["employee"]["name"] == "Bob" and rec["employee"]["role"] == "Learner"
    [t] = rec["trainings"]
    assert (t["courseName"], t["status"], t["statusLabel"], t["progressPct"]) == ("Course C010", "completed", "Pass (1 attempt)", 100)
    assert (t["score"], t["attemptCount"], t["hasScoreReport"], t["trainingHours"]) == (85.0, 1, True, 2.5)
    assert (t["certificateNumber"], t["certificateExpired"]) == ("KAN-ACME-1-202611-700", True)
    s = rec["summary"]
    assert (s["trainings"], s["completed"], s["completionRate"], s["trainingHours"], s["averageScore"]) == (1, 1, 100, 2.5, 85.0)
    assert (s["certificates"], s["validCertificates"]) == (1, 0)
    assert rec["policies"] is None  # the organisation has no Policy Documents


def test_an_open_training_past_its_due_date_is_overdue(db, history, world):
    batch_id = "22222222-2222-4222-8222-222222222222"
    db.add(lm.Batch(
        batch_id=uuid.UUID(batch_id), tenant_id=world.acme, course_id=world.live, user_id=world.learner_a, name="Nov batch",
        start_date=date(2026, 1, 1), end_date=date.today() + timedelta(days=30), due_date=date.today() - timedelta(days=1),
    ))
    db.get(lm.Enrollment, world.enr_a).batch_id = uuid.UUID(batch_id)
    db.commit()
    rec = history().get(f"{BASE}/{world.learner_a}").json()
    [t] = rec["trainings"]
    assert (t["batchName"], t["isOverdue"]) == ("Nov batch", True)
    assert rec["summary"]["overdue"] == 1 and rec["summary"]["inProgress"] == 1


def test_the_history_privilege_opens_the_score_report_and_the_certificate(history, learner, world, bob_done):
    from app.services.learning import _readable_certificate

    assert history().get(f"/lms/reports/completion/enrollments/{world.enr_b}/score-report").status_code == 200
    # Ann may open her colleague Bob's certificate with the history privilege alone (the drawing itself needs a template
    # this test does not seed, so the access rule is checked directly)
    ctx = learner(world.learner_a)
    ctx._privileges = {VIEW}
    assert _readable_certificate(ctx, 700).number == "KAN-ACME-1-202611-700"


# ------------------------------------------------------------------------------------------------ exports
def test_an_employees_record_exports_with_who_it_is_and_is_audited(db, history, world, bob_done):
    r = history("report.export").get(f"{BASE}/{world.learner_b}/export", params={"format": "xlsx"})
    assert r.status_code == 200
    assert "Employee_Training_History" in r.headers["content-disposition"]
    ws = load_workbook(io.BytesIO(r.content)).active
    col_a = [ws.cell(row=i, column=1).value for i in range(1, ws.max_row + 1)]

    assert col_a[1] == "Employee Training History" and "Employee: Bob" in col_a
    header = col_a.index("Course") + 1
    assert [c.value for c in ws[header]][:3] == ["Course", "Course Code", "Category"]
    assert ws.cell(row=header + 1, column=1).value == "Course C010"
    assert "Summary" in col_a and "Training Hours Completed" in col_a

    entry = db.query(lm.LmsAuditLog).filter_by(action="report_exported", entity_id="employee-history").one()
    assert entry.details["userId"] == world.learner_b


def test_the_list_exports_as_csv(history, world):
    r = history("report.export").get(f"{BASE}/export", params={"format": "csv", "state": "all"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    text = r.content.decode("utf-8")
    assert "All employees" in text and "Ann" in text and "Bob" in text and "Cat" not in text


# ------------------------------------------------------------------------- an employee's own history (self view)
MINE = "/lms/my/training-history"


def test_an_employee_sees_only_their_own_history(admin_client, world, bob_done):
    bob = admin_client("learning.view", user_id=world.learner_b)

    rec = bob.get(MINE).json()
    assert rec["employee"]["name"] == "Bob"
    assert [t["enrollmentId"] for t in rec["trainings"]] == [world.enr_b]
    # an id in the request changes nothing: it is always the signed-in employee
    assert bob.get(MINE, params={"userId": world.learner_a}).json()["employee"]["name"] == "Bob"
    # and the organisation-wide report stays closed to them
    assert bob.get(BASE).status_code == 403
    assert bob.get(f"{BASE}/{world.learner_a}").status_code == 403


def test_an_employee_exports_their_own_history_without_the_report_privileges(admin_client, world, bob_done):
    r = admin_client("learning.view", user_id=world.learner_b).get(f"{MINE}/export", params={"format": "xlsx"})
    assert r.status_code == 200
    col_a = [c.value for c in load_workbook(io.BytesIO(r.content)).active["A"]]
    assert "Employee: Bob" in col_a and "Course C010" in col_a


def test_the_own_history_needs_my_learning(admin_client, world):
    assert admin_client("dashboard.view", user_id=world.learner_b).get(MINE).status_code == 403
