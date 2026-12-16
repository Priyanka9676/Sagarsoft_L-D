"""Create Schedule with several courses: one batch per course, all or nothing."""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from app import models as m
from app.repositories import batches as batch_repo

BASE = "/lms/batches/multiple"


@pytest.fixture(autouse=True)
def no_advisory_lock(monkeypatch):
    monkeypatch.setattr(batch_repo, "lock_batch_creation", lambda *a, **k: None)  # SQLite has no advisory locks


def _create(client, course_ids, user_ids=(), name="Batch A"):
    start = date.today() + timedelta(days=3)
    return client.post(BASE, json={
        "courseIds": course_ids, "name": name, "startDate": str(start), "endDate": str(start + timedelta(days=20)),
        "userIds": list(user_ids),
    })


def _members(db, course_id):
    db.expire_all()
    return sorted(b.user_id for b in db.query(m.Batch).filter_by(course_id=course_id))


def test_one_batch_for_each_course(admin_client, world, db):
    made = _create(admin_client("batch.manage"), [world.tenant_made, world.spare], [world.learner_a, world.learner_b])
    assert made.status_code == 201, made.text
    body = made.json()
    assert [(b["courseId"], b["addedCount"]) for b in body["batches"]] == [(world.tenant_made, 2), (world.spare, 2)]
    assert len({b["batchId"] for b in body["batches"]}) == 2
    assert (body["addedCount"], body["skippedCount"], body["skippedCourses"]) == (4, 0, [])
    assert _members(db, world.spare) == sorted([world.learner_a, world.learner_b])


def test_someone_who_has_one_course_is_left_out_of_that_course_only(admin_client, world, db):
    made = _create(admin_client("batch.manage"), [world.live, world.spare], [world.learner_a])
    assert made.status_code == 201, made.text
    body = made.json()
    assert [b["courseId"] for b in body["batches"]] == [world.spare]
    assert body["skippedCourses"] == ["Course C010"]
    assert _members(db, world.live) == []


def test_nobody_left_in_any_course(admin_client, world):
    made = _create(admin_client("batch.manage"), [world.live], [world.learner_a])
    assert made.status_code == 422, made.text


def test_filters_are_resolved_course_by_course(admin_client, world, db):
    made = _create(admin_client("batch.manage"), [world.live, world.spare])
    assert made.status_code == 201, made.text
    assert [b["courseId"] for b in made.json()["batches"]] == [world.spare]
    assert _members(db, world.spare) == sorted([world.learner_a, world.learner_b])


def test_a_taken_name_in_one_course_writes_nothing(admin_client, world, db):
    client = admin_client("batch.manage")
    assert _create(client, [world.spare], [world.learner_a]).status_code == 201
    made = _create(client, [world.tenant_made, world.spare], [world.learner_b])
    assert made.status_code == 409, made.text
    assert _members(db, world.tenant_made) == []


def test_an_unknown_course_writes_nothing(admin_client, world, db):
    made = _create(admin_client("batch.manage"), [world.spare, 999999], [world.learner_a])
    assert made.status_code == 404, made.text
    assert _members(db, world.spare) == []


def test_needs_batch_manage_and_a_course(admin_client, world):
    assert _create(admin_client("content.view"), [world.spare], [world.learner_a]).status_code == 403
    assert _create(admin_client("batch.manage"), [], [world.learner_a]).status_code == 422
