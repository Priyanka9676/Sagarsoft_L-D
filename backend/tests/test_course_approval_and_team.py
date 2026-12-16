"""Course approval (an L&D course is published only after an approver says so) and team-only reports (a manager sees
their direct reports and nobody else)."""
from __future__ import annotations

import pytest

from app import models as m

COURSES = "/lms/authoring/courses"
APPROVALS = "/lms/course-approvals"
HISTORY = "/lms/reports/employee-history"
BOSS = 1002

AUTHOR = ("content.view",)
APPROVER = ("content.view", "course.approve")
MANAGER = ("report.employee_history.view", "report.completion.view")


@pytest.fixture()
def people(db, world):
    """learner_a is the author, learner_b the approver; BOSS manages learner_b only."""
    db.add(m.LmsUser(id=BOSS, name="Max", password_hash="x", role_id=1, is_active=True))
    db.flush()
    db.get(m.LmsUser, world.learner_b).manager_user_id = BOSS
    db.commit()


def author(admin_client, world):
    return admin_client(*AUTHOR, user_id=world.learner_a)


def approver(admin_client, world):
    return admin_client(*APPROVER, user_id=world.learner_b)


def new_course(client, name="Fire Safety") -> int:
    r = client.post(COURSES, json={"name": name, "category": "Technical", "level": "Foundation", "deliveryMode": "Self-paced"})
    assert r.status_code == 201, r.text
    assert (r.json()["approvalStatus"], r.json()["status"]) == ("draft", "Inactive")
    return r.json()["id"]


def add_module(client, course_id: int):
    return client.post(f"{COURSES}/{course_id}/modules", json={"order": 1, "title": "Intro", "type": "text", "content": "<p>x</p>"})


def add_question(client, course_id: int):
    return client.post(
        f"{COURSES}/{course_id}/quiz-questions",
        json={"type": "single choice", "text": "Which?", "options": ["A", "B"], "correctIndex": 0},
    )


def send(client, course_id: int):
    return client.post(f"{APPROVALS}/{course_id}/submit")


def finished_course(admin_client, world) -> int:
    """A draft with its module and question, sent for approval."""
    course_id = new_course(author(admin_client, world))
    assert add_module(author(admin_client, world), course_id).status_code == 201
    assert add_question(author(admin_client, world), course_id).status_code == 201
    assert send(author(admin_client, world), course_id).status_code == 204
    return course_id


def test_an_authors_course_is_published_only_once_approved(admin_client, world, people):
    course_id = finished_course(admin_client, world)
    assert author(admin_client, world).put(f"{COURSES}/{course_id}", json={"status": "Active"}).status_code == 403
    assert approver(admin_client, world).put(f"{COURSES}/{course_id}", json={"status": "Active"}).status_code == 409
    assert author(admin_client, world).post(f"{APPROVALS}/{course_id}/approve").status_code == 403

    pending = approver(admin_client, world).get(APPROVALS).json()
    assert [(r["courseId"], r["status"], r["moduleCount"], r["requestedBy"]) for r in pending["items"]] == [
        (course_id, "pending", 1, "Ann")
    ]
    assert pending["counts"] == {"pending": 1, "approved": 0, "rejected": 0}

    assert approver(admin_client, world).post(f"{APPROVALS}/{course_id}/approve").status_code == 204
    [row] = approver(admin_client, world).get(APPROVALS).json()["items"]
    assert (row["status"], row["decidedBy"]) == ("approved", "Bob")
    listed = approver(admin_client, world).get("/lms/content/courses", params={"status": "Active"}).json()
    assert course_id in [c["id"] for c in listed]


def test_an_author_cannot_change_a_course_once_it_is_approved(admin_client, world, people):
    course_id = finished_course(admin_client, world)
    approver(admin_client, world).post(f"{APPROVALS}/{course_id}/approve")
    client = author(admin_client, world)
    assert client.put(f"{COURSES}/{course_id}", json={"description": "changed"}).status_code == 403
    assert client.put(f"{COURSES}/{course_id}", json={"status": "Inactive", "reason": "old"}).status_code == 403
    assert add_module(client, course_id).status_code == 403


def test_a_draft_is_sent_only_with_a_module_and_a_question(admin_client, world, people):
    course_id = new_course(author(admin_client, world))
    assert approver(admin_client, world).get(APPROVALS).json()["items"] == []  # a draft is not a request yet
    assert approver(admin_client, world).post(f"{APPROVALS}/{course_id}/approve").status_code == 409
    assert send(author(admin_client, world), course_id).status_code == 409
    assert add_module(author(admin_client, world), course_id).status_code == 201
    refused = send(author(admin_client, world), course_id)
    assert refused.status_code == 409 and "quiz question" in refused.text
    assert add_question(author(admin_client, world), course_id).status_code == 201
    assert send(author(admin_client, world), course_id).status_code == 204


def test_a_pending_course_is_locked_until_it_is_withdrawn(admin_client, world, people):
    course_id = finished_course(admin_client, world)
    assert add_module(author(admin_client, world), course_id).status_code == 403
    assert add_question(author(admin_client, world), course_id).status_code == 403
    assert author(admin_client, world).post(f"{APPROVALS}/{course_id}/withdraw").status_code == 204
    assert approver(admin_client, world).get(APPROVALS).json()["items"] == []
    assert add_module(author(admin_client, world), course_id).status_code == 201


def test_a_rejected_course_is_corrected_and_sent_again(admin_client, world, people):
    course_id = finished_course(admin_client, world)
    assert approver(admin_client, world).post(f"{APPROVALS}/{course_id}/reject", json={"reason": "Add a quiz"}).status_code == 204
    [row] = author(admin_client, world).get(APPROVALS).json()["items"]
    assert (row["status"], row["rejectionReason"]) == ("rejected", "Add a quiz")
    assert add_module(author(admin_client, world), course_id).status_code == 201  # open to its author again
    assert approver(admin_client, world).post(f"{APPROVALS}/{course_id}/approve").status_code == 409
    assert send(author(admin_client, world), course_id).status_code == 204
    assert approver(admin_client, world).post(f"{APPROVALS}/{course_id}/approve").status_code == 204


def test_an_author_sees_only_their_own_requests(admin_client, world, people):
    finished_course(admin_client, world)
    other = admin_client(*AUTHOR, user_id=world.learner_b)
    assert other.get(APPROVALS).json()["items"] == []


def test_an_approvers_own_course_is_published_at_once(admin_client, world, people):
    r = approver(admin_client, world).post(COURSES, json={"name": "Direct", "category": "Technical", "level": "Foundation", "deliveryMode": "Self-paced"})
    assert (r.json()["approvalStatus"], r.json()["status"]) == ("approved", "Active")
    assert approver(admin_client, world).get(APPROVALS).json()["items"] == []


def test_a_manager_sees_their_direct_reports_and_no_one_else(admin_client, world, people):
    boss = admin_client(*MANAGER, user_id=BOSS)
    assert [r["userId"] for r in boss.get(HISTORY).json()["items"]] == [world.learner_b]
    assert boss.get(f"{HISTORY}/{world.learner_b}").status_code == 200
    assert boss.get(f"{HISTORY}/{world.learner_a}").status_code == 404
    assert [r["employeeName"] for r in boss.get("/lms/reports/completion").json()["items"]] == ["Bob"]
    assert boss.get(f"/lms/reports/completion/enrollments/{world.enr_a}/score-report").status_code == 404


def test_the_organisation_privilege_sees_everyone(admin_client, world, people):
    hr = admin_client(*MANAGER, "report.organization.view", user_id=BOSS)
    assert hr.get(HISTORY).json()["total"] == 3
    assert hr.get(f"{HISTORY}/{world.learner_a}").status_code == 200


def test_the_progress_report_shows_and_filters_by_org_band_and_grade(admin_client, world, people, db):
    db.add_all([m.Band(id=0, name="B1"), m.Grade(id=0, name="G1")])
    db.get(m.LmsUser, world.learner_b).designation = "tester"  # matched ignoring case
    db.commit()
    hr = admin_client(*MANAGER, "report.organization.view", "report.export", user_id=BOSS)
    report = "/lms/reports/completion"
    [row] = hr.get(report, params={"org": "Tech", "band": "B1", "grade": "G1"}).json()["items"]
    assert (row["employeeName"], row["org"], row["band"], row["grade"]) == ("Bob", "Tech", "B1", "G1")
    assert hr.get(report, params={"org": "Support"}).json()["total"] == 0
    assert hr.get(report).json()["total"] == 2
    # every filter but status takes several values
    both = {"org": "Tech,Support", "band": "B1,B9", "courseId": f"{world.live},{world.spare}"}
    assert [r["employeeName"] for r in hr.get(report, params=both).json()["items"]] == ["Bob"]
    assert hr.get(report, params={"courseId": "1,x"}).status_code == 422
    assert hr.get(report, params={"batchId": "nope"}).status_code == 422
    assert hr.get(f"{report}/filters").json()["bands"] == ["B1"]
    assert hr.get(f"{report}/export", params={"format": "csv", "grade": "G1"}).status_code == 200
