"""Request to Enroll: the employee asks, their manager decides, an admin puts them in a batch."""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from app import models as m
from app.repositories import batches as batch_repo

MANAGER = 2000
EMPLOYEE = ("enrollment.request", "course_catalog.view", "learning.view")
APPROVER = ("enrollment.request.approve",)
ADMIN = ("batch.manage",)
BASE = "/lms/enrollment-requests"


@pytest.fixture()
def team(db, world, monkeypatch):
    """Ann reports to Mia (whose role may approve team requests); Bob has no manager."""
    monkeypatch.setattr(batch_repo, "lock_batch_creation", lambda *a, **k: None)  # SQLite has no advisory locks
    db.add(m.Role(id=5, code="manager", name="Manager"))
    db.add(m.Privilege(id=1, code="enrollment.request.approve", name="Approve Team Requests", module="learning_mgmt"))
    db.flush()
    db.add(m.RolePrivilege(role_id=5, privilege_id=1, is_default=True, is_active=True))
    db.add(m.LmsUser(id=MANAGER, name="Mia", password_hash="x", role_id=5, is_active=True))
    db.flush()
    db.get(m.LmsUser, world.learner_a).manager_user_id = MANAGER
    db.commit()


def _ask(client, course_id, **fields):
    return client.post(BASE, json={"courseId": course_id, **fields})


def _batch(client, course_id, user_ids, name="Batch A"):
    start = date.today() + timedelta(days=3)
    return client.post("/lms/batches", json={
        "courseId": course_id, "name": name, "startDate": str(start), "endDate": str(start + timedelta(days=20)),
        "userIds": user_ids,
    })


def _status(db, request_id):
    db.expire_all()
    return db.get(m.EnrollmentRequest, request_id).status.value


def test_manager_approves_then_admin_schedules(admin_client, world, team, db):
    made = _ask(admin_client(*EMPLOYEE), world.spare, note="  For my project  ")
    assert made.status_code == 201, made.text
    rid = made.json()["id"]
    assert made.json()["status"] == "waiting_manager"
    logged = db.query(m.LmsAuditLog).filter_by(action="enrollment_requested").one()
    assert logged.entity_id == str(rid)

    client = admin_client(*APPROVER, user_id=MANAGER)
    listed = client.get(BASE).json()
    assert [(r["employeeName"], r["note"], r["canApprove"]) for r in listed["items"]] == [("Ann", "For my project", True)]
    assert listed["counts"]["waiting_manager"] == 1
    assert client.post(f"{BASE}/{rid}/approve").status_code == 204
    assert _status(db, rid) == "waiting_batch"
    assert client.post(f"{BASE}/{rid}/approve").status_code == 409

    assert _batch(admin_client(*ADMIN, user_id=MANAGER), world.spare, [world.learner_a]).status_code == 201
    assert _status(db, rid) == "scheduled"


def test_without_a_manager_the_request_goes_to_the_admin(admin_client, world, team):
    made = _ask(admin_client(*EMPLOYEE, user_id=world.learner_b), world.spare)
    assert made.json()["status"] == "waiting_batch"
    admin = admin_client(*ADMIN, user_id=MANAGER)
    assert [r["employeeName"] for r in admin.get(BASE).json()["items"]] == ["Bob"]
    assert admin.post(f"{BASE}/{made.json()['id']}/reject", json={"reason": "No seats"}).status_code == 204


def test_who_may_not_ask(admin_client, world, team):
    client = admin_client(*EMPLOYEE)
    assert _ask(client, world.live).status_code == 409  # already assigned
    assert _ask(client, world.retired).status_code == 404  # not published
    assert _ask(client, world.spare).status_code == 201
    assert _ask(client, world.spare).status_code == 409  # already asked
    assert _ask(admin_client("learning.view"), world.tenant_made).status_code == 403


def test_only_the_manager_or_an_admin_decides(admin_client, world, team):
    rid = _ask(admin_client(*EMPLOYEE), world.spare).json()["id"]
    stranger = admin_client(*APPROVER, user_id=world.learner_b)
    assert stranger.get(BASE).json()["items"] == []
    assert stranger.post(f"{BASE}/{rid}/approve").status_code == 404
    own = admin_client(*ADMIN, user_id=world.learner_a)
    assert own.post(f"{BASE}/{rid}/approve").status_code == 404  # nobody approves their own request


def test_a_cancelled_or_rejected_request_can_be_made_again(admin_client, world, team):
    client = admin_client(*EMPLOYEE)
    rid = _ask(client, world.spare).json()["id"]
    assert client.post(f"{BASE}/{rid}/cancel").status_code == 204
    rid = _ask(client, world.spare).json()["id"]
    manager = admin_client(*APPROVER, user_id=MANAGER)
    assert manager.post(f"{BASE}/{rid}/reject", json={"reason": "After the release"}).status_code == 204
    found = {c["id"]: c for c in admin_client(*EMPLOYEE).get("/lms/courses/search").json()["items"]}
    assert (found[world.spare]["myRequestStatus"], found[world.spare]["myRequestReason"]) == ("rejected", "After the release")
    assert _ask(admin_client(*EMPLOYEE), world.spare).status_code == 201


def test_a_rejected_batch_opens_the_request_again(admin_client, world, team, db):
    db.add(m.Setting(key="batch_approval_required", value=True))
    db.commit()
    rid = _ask(admin_client(*EMPLOYEE, user_id=world.learner_b), world.spare).json()["id"]
    admin = admin_client(*ADMIN, "batch.approve", user_id=MANAGER)
    batch_id = _batch(admin, world.spare, [world.learner_b]).json()["batchId"]
    assert _status(db, rid) == "scheduled"
    assert admin.post(f"/lms/batches/{batch_id}/reject", json={"reason": "No trainer"}).status_code == 204
    assert _status(db, rid) == "waiting_batch"


def test_the_catalog_shows_admins_the_numbers_and_employees_none(admin_client, world, team):
    _ask(admin_client(*EMPLOYEE), world.spare)

    def card(client, course_id):
        return {c["id"]: c for c in client.get("/lms/courses/search").json()["items"]}[course_id]

    admin = admin_client("course_catalog.view", "batch.manage", user_id=MANAGER)
    assert card(admin, world.spare)["waitingRequestCount"] == 1
    assert card(admin, world.live)["completedCount"] == 1
    mine = card(admin_client(*EMPLOYEE), world.spare)
    assert mine["waitingRequestCount"] is None and mine["myRequestStatus"] == "waiting_manager"
