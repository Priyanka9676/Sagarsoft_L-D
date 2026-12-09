"""Tenant LMS: a completed course can be opened again up to and including the batch end date, without recording anything."""
from __future__ import annotations

import uuid
from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app import models as m
from app import models as lm
from app.core.enums import EnrollmentStatus
from app.repositories.scope import can_review
from app.services import content, enrollments, learning
from app.core.utils import utcnow

TODAY = date(2026, 11, 4)


@pytest.mark.parametrize("status, end, expected", [
    (EnrollmentStatus.COMPLETED, TODAY + timedelta(days=1), True),
    (EnrollmentStatus.COMPLETED, TODAY, True),  # the end date itself still counts
    (EnrollmentStatus.COMPLETED, TODAY - timedelta(days=1), False),
    (EnrollmentStatus.COMPLETED, None, True),  # no batch: no limit
    (EnrollmentStatus.IN_PROGRESS, TODAY + timedelta(days=1), False),
    (EnrollmentStatus.ENROLLED, None, False),
])
def test_can_review(status, end, expected):
    assert can_review(status, end, TODAY) is expected


@pytest.fixture()
def batch_ending(db, world):
    """Puts the completed enrolment of learner B in a batch that ends `days` from today."""

    def make(days: int) -> None:
        batch_id, end = uuid.uuid4(), utcnow().date() + timedelta(days=days)
        db.add(lm.Batch(batch_id=batch_id, tenant_id=world.acme, course_id=world.live, user_id=world.learner_b, name="B1",
                        start_date=end - timedelta(days=30), end_date=end))
        db.flush()
        db.get(lm.Enrollment, world.enr_b).batch_id = batch_id
        db.commit()

    return make


def test_completed_course_opens_until_the_end_date(learner, world, batch_ending):
    batch_ending(0)
    ctx = learner(world.learner_b)
    assert learning.get_module_content(ctx, world.enr_b, world.module).title == "Intro"
    assert enrollments.get_enrollment(ctx, world.enr_b)["canReview"] is True
    assert next(i for i in learning.my_learning(ctx, "completed").items if i.enrollment_id == world.enr_b).can_review is True


def test_completed_course_closes_after_the_end_date(learner, world, batch_ending):
    batch_ending(-1)
    ctx = learner(world.learner_b)
    with pytest.raises(HTTPException) as e:
        learning.get_module_content(ctx, world.enr_b, world.module)
    assert e.value.status_code == 403 and "preview period" in e.value.detail
    assert enrollments.get_enrollment(ctx, world.enr_b)["canReview"] is False
    item = next(i for i in learning.my_learning(ctx, "completed").items if i.enrollment_id == world.enr_b)
    # still a completed course with its certificate: not moved to Expired
    assert item.can_review is False and item.is_expired is False


def test_unfinished_course_past_the_end_date_still_says_expired(learner, world, db):
    batch_id, end = uuid.uuid4(), utcnow().date() - timedelta(days=1)
    db.add(lm.Batch(batch_id=batch_id, tenant_id=world.acme, course_id=world.live, user_id=world.learner_a, name="A1",
                    start_date=end - timedelta(days=30), end_date=end))
    db.flush()
    db.get(lm.Enrollment, world.enr_a).batch_id = batch_id
    db.commit()
    with pytest.raises(HTTPException) as e:
        learning.get_module_content(learner(world.learner_a), world.enr_a, world.module)
    assert e.value.detail == "This course has expired"


def _grant(ctx, enrollment_id):
    db = ctx.db
    return content.Grant(user=ctx.user, enrollment=db.get(lm.Enrollment, enrollment_id), course=db.get(m.Course, enrollment_id and 10),
                         package=db.get(m.ScormPackage, db.get(m.Course, 10).scorm_package_id), db=db)


def _player_config(monkeypatch, grant) -> dict:
    captured = {}
    monkeypatch.setattr(content, "player_template", lambda: "")
    monkeypatch.setattr(content.player_page, "render_player", lambda _t, *, config, **_kw: captured.update(config) or "")
    content._player_html(grant, {"href": "index.html", "title": "One"}, "", False)
    return captured


def test_scorm_player_of_a_completed_course_does_not_save(learner, world, monkeypatch):
    config = _player_config(monkeypatch, _grant(learner(world.learner_b), world.enr_b))
    assert config["launchToken"] == "" and config["progressUrl"] == "" and config["localBackup"] is False


def test_scorm_player_of_an_unfinished_course_still_saves(learner, world, monkeypatch):
    config = _player_config(monkeypatch, _grant(learner(world.learner_a), world.enr_a))
    assert config["launchToken"] == "cookie" and config["progressUrl"] and config["localBackup"] is True


def test_a_save_from_a_completed_course_writes_nothing(learner, world, monkeypatch):
    def must_not_run(*_a, **_kw):
        raise AssertionError("a completed course must not record SCORM progress")

    monkeypatch.setattr(content, "save_and_evaluate", must_not_run)
    request = SimpleNamespace(headers={"sec-fetch-site": "same-origin"})
    response = content.save_progress(_grant(learner(world.learner_b), world.enr_b), request, None, None, "sco1")
    assert response.status_code == 200
