"""Requests that used to answer 500 or were wrongly accepted, sent through the real routes."""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from app.repositories import authoring as authoring_repo

from .conftest import World as W


@pytest.fixture()
def client(admin_client, monkeypatch):
    monkeypatch.setattr(authoring_repo, "lock_course_authoring", lambda *a, **k: None)  # SQLite has no advisory locks
    return admin_client("content.view", "batch.manage", "announcement.manage", "audit_log.view")


def test_creating_and_editing_a_course_answers_with_the_course(client):
    created = client.post("/lms/authoring/courses", json={"name": "Brand New Course", "category": "Management", "level": "Foundation", "deliveryMode": "Self-paced"})
    assert created.status_code == 201, created.text
    assert created.json()["isTenantCreation"] is True
    edited = client.put(f"/lms/authoring/courses/{created.json()['id']}", json={"description": "Changed"})
    assert edited.status_code == 200, edited.text
    assert edited.json()["description"] == "Changed"


def _batch(**kw):
    today = date.today()
    return {"courseId": W.live, "name": "Wave", "startDate": str(today), "endDate": str(today + timedelta(days=9)),
            "userIds": [W.learner_b], **kw}


@pytest.mark.parametrize("body", [
    _batch(name="   "),
    _batch(startDate="2020-01-01", endDate="2020-02-01"),
])
def test_a_blank_or_already_over_batch_is_refused(client, body):
    assert client.post("/lms/batches", json=body).status_code == 422


def test_spaces_do_not_make_up_a_title(client):
    body = {"courseId": W.live, "title": "  a  ", "message": "x"}
    assert client.post("/lms/announcements", json=body).status_code == 422


@pytest.mark.parametrize("path", [
    f"/lms/courses/{10**30}",
    f"/lms/enrollments/{10**30}",
])
def test_a_number_beyond_the_database_is_refused_not_a_crash(client, path):
    assert client.get(path).status_code == 422


def test_the_last_day_of_the_calendar_is_a_usable_end_date(client):
    assert client.get("/lms/audit-log", params={"dateTo": "9999-12-31"}).status_code == 200
