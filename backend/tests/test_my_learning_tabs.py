"""Tenant LMS My Learning: the Assigned tab (every course) next to the Not started / In progress / Completed / Expired buckets."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app import models as lm
from app.core.enums import EnrollmentStatus
from app.services import learning
from app.core.utils import utcnow


@pytest.fixture()
def one_of_each(db, world):
    """Learner A ends up with a course in every bucket: in progress (seeded), not started, expired, and one completed after its end date."""
    today = utcnow().date()

    def enrol(id_, course_id, status, end_days=None):
        batch_id = None
        if end_days is not None:
            batch_id, end = uuid.uuid4(), today + timedelta(days=end_days)
            db.add(lm.Batch(batch_id=batch_id, tenant_id=world.acme, course_id=course_id, user_id=world.learner_a, name=f"B{id_}",
                            start_date=end - timedelta(days=30), end_date=end))
            db.flush()
        db.add(lm.Enrollment(id=id_, tenant_id=world.acme, user_id=world.learner_a, course_id=course_id, status=status, batch_id=batch_id))

    enrol(6001, world.spare, EnrollmentStatus.ENROLLED)  # not started, no end date
    enrol(6002, world.pending, EnrollmentStatus.ENROLLED, end_days=-5)  # not finished and past the end date: expired
    enrol(6003, world.retired, EnrollmentStatus.COMPLETED, end_days=-5)  # finished late: still completed, never expired
    db.commit()
    return {"not_started": 6001, "expired": 6002, "completed": 6003, "in_progress": world.enr_a}


def _ids(out):
    return {i.enrollment_id for i in out.items}


def test_no_tab_and_assigned_both_return_every_course(learner, world, one_of_each):
    ctx = learner(world.learner_a)
    everything = learning.my_learning(ctx, None)
    assert _ids(everything) == set(one_of_each.values())
    assert _ids(learning.my_learning(ctx, "assigned")) == _ids(everything)
    assert len(everything.items) == everything.stats.total == 4


def test_each_bucket_holds_only_its_courses(learner, world, one_of_each):
    ctx = learner(world.learner_a)
    for tab, enrollment_id in one_of_each.items():
        assert _ids(learning.my_learning(ctx, tab)) == {enrollment_id}


def test_stats_are_the_same_whatever_the_tab_and_add_up(learner, world, one_of_each):
    ctx = learner(world.learner_a)
    stats = learning.my_learning(ctx, None).stats
    assert (stats.not_started, stats.in_progress, stats.completed, stats.expired) == (1, 1, 1, 1)
    assert stats.total == stats.not_started + stats.in_progress + stats.completed + stats.expired
    assert stats.completion_pct == 25
    assert learning.my_learning(ctx, "expired").stats == stats


def test_a_tab_that_is_not_known_is_rejected(learner, world):
    with pytest.raises(HTTPException) as e:
        learning.my_learning(learner(world.learner_a), "bogus")
    assert e.value.status_code == 422
    assert "assigned" in e.value.detail and "not_started" in e.value.detail


def test_stats_serialise_camel_case(learner, world):
    stats = learning.my_learning(learner(world.learner_a), None).stats.model_dump(by_alias=True)
    assert set(stats) == {"total", "notStarted", "inProgress", "completed", "expired", "completionPct", "hoursCompleted"}
