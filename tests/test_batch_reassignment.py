"""Tenant LMS: a learner can be given the same course again in a new batch once the previous assignment has expired."""
from __future__ import annotations

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.exc import IntegrityError

from app import models as lm
from app.core.enums import BatchStatus, EnrollmentStatus
from app.repositories import batches as batch_repo
from app.repositories import enrollments as enrollment_repo

TODAY = date(2026, 11, 4)
DAY = timedelta(days=1)
LEARNER = 2000  # not one of the seeded learners: starts with no assignment at all


@pytest.fixture()
def learner_d(db, world):
    db.add(lm.LmsUser(id=LEARNER, tenant_id=world.acme, name="Dee", password_hash="x", role_id=1, is_active=True))
    db.commit()
    return LEARNER


@pytest.fixture()
def assign(db, world, learner_d):
    """`assign(end=..., due=..., status=..., batch_status=..., enrolled=...)` -> batch id. Gives the learner a batch of the
    course (starting 60 days before `end`) and, when `enrolled`, the enrolment in it."""

    def make(*, end: date, due: date | None = None, status=EnrollmentStatus.ENROLLED, batch_status=BatchStatus.SCHEDULED,
             enrolled: bool = True, name: str = "B") -> uuid.UUID:
        batch_id = uuid.uuid4()
        db.add(lm.Batch(batch_id=batch_id, tenant_id=world.acme, course_id=world.live, user_id=learner_d, name=name,
                        start_date=end - 60 * DAY, end_date=end, due_date=due, status=batch_status))
        db.flush()
        if enrolled:
            db.add(lm.Enrollment(tenant_id=world.acme, user_id=learner_d, course_id=world.live, batch_id=batch_id, status=status))
        db.commit()
        return batch_id

    return make


def reason(db, world):
    """The learner's current assignment reason on the course (None = free to be assigned), via both queries."""
    found = batch_repo.assigned_user_reasons(db, world.acme, world.live, TODAY, [LEARNER]).get(LEARNER)
    as_select = LEARNER in set(db.scalars(batch_repo.assigned_users_select(world.acme, world.live, TODAY)))
    assert as_select == (found is not None)
    return found[0] if found else None


def test_live_assignment_blocks(db, world, assign):
    assign(end=TODAY + 10 * DAY)
    assert reason(db, world) == "enrolled"


@pytest.mark.parametrize("status", [EnrollmentStatus.ENROLLED, EnrollmentStatus.IN_PROGRESS])
def test_expired_by_end_date_frees_the_learner(db, world, assign, status):
    assign(end=TODAY - DAY, status=status)
    assert reason(db, world) is None


def test_expired_by_due_date_frees_the_learner_even_though_the_batch_still_runs(db, world, assign):
    assign(end=TODAY + 10 * DAY, due=TODAY - DAY)
    assert reason(db, world) is None


def test_due_date_still_valid_today(db, world, assign):
    assign(end=TODAY + 10 * DAY, due=TODAY)
    assert reason(db, world) == "enrolled"


def test_enrolment_without_a_batch_never_expires(db, world, learner_d):
    db.add(lm.Enrollment(tenant_id=world.acme, user_id=learner_d, course_id=world.live, status=EnrollmentStatus.IN_PROGRESS))
    db.commit()
    assert reason(db, world) == "enrolled"


def test_completed_enrolment_keeps_blocking_after_its_dates_passed(db, world, assign):
    assign(end=TODAY - 5 * DAY, due=TODAY - 10 * DAY, status=EnrollmentStatus.COMPLETED)
    assert reason(db, world) == "completed"


def test_pending_approval_batch_keeps_blocking_whatever_its_dates(db, world, assign):
    assign(end=TODAY - 5 * DAY, due=TODAY - 10 * DAY, batch_status=BatchStatus.PENDING_APPROVAL, enrolled=False)
    assert reason(db, world) == "pending_batch"


def test_scheduled_batch_row_alone_does_not_block(db, world, assign):
    """A scheduled batch row never blocks by itself: the enrolment decides, and here there is none."""
    assign(end=TODAY + 10 * DAY, batch_status=BatchStatus.SCHEDULED, enrolled=False)
    assert reason(db, world) is None


def test_rejected_batch_does_not_block(db, world, assign):
    assign(end=TODAY + 10 * DAY, batch_status=BatchStatus.REJECTED, enrolled=False)
    assert reason(db, world) is None


def test_expired_assignment_does_not_hide_a_live_one(db, world, assign):
    assign(end=TODAY - 5 * DAY, name="Old")
    assign(end=TODAY + 30 * DAY, name="New")
    found = batch_repo.assigned_user_reasons(db, world.acme, world.live, TODAY, [LEARNER])
    assert found[LEARNER] == ("enrolled", "New")


def test_same_course_can_be_enrolled_in_a_second_batch_but_not_twice_in_one(db, world, assign):
    old = assign(end=TODAY - 5 * DAY, name="Old")
    new = assign(end=TODAY + 30 * DAY, name="New")
    rows = db.scalars(select(lm.Enrollment).where(lm.Enrollment.user_id == LEARNER)).all()
    assert {e.batch_id for e in rows} == {old, new}
    db.add(lm.Enrollment(tenant_id=world.acme, user_id=LEARNER, course_id=world.live, batch_id=new))
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_new_enrolment_is_fresh_and_the_old_one_is_untouched(db, world, assign):
    old = assign(end=TODAY - 5 * DAY, status=EnrollmentStatus.IN_PROGRESS)
    old_enrollment = db.scalars(select(lm.Enrollment).where(lm.Enrollment.batch_id == old)).one()
    old_enrollment.progress_pct = 60
    db.commit()
    new = assign(end=TODAY + 30 * DAY, enrolled=False, name="New")
    db.flush()
    db.add(lm.Enrollment(tenant_id=world.acme, user_id=LEARNER, course_id=world.live, batch_id=new))
    db.commit()
    fresh = db.scalars(select(lm.Enrollment).where(lm.Enrollment.batch_id == new)).one()
    assert (fresh.status, fresh.progress_pct, fresh.id != old_enrollment.id) == (EnrollmentStatus.ENROLLED, 0, True)
    assert (old_enrollment.status, old_enrollment.progress_pct, old_enrollment.is_active) == (EnrollmentStatus.IN_PROGRESS, 60, True)


def test_insert_new_conflicts_on_the_batch_too():
    """The ON CONFLICT target must match the new unique constraint, or Postgres rejects the statement."""
    captured = {}

    class Db:
        def execute(self, stmt):
            captured["sql"] = str(stmt.compile(dialect=postgresql.dialect()))
            return []

    enrollment_repo.insert_new(Db(), 1, 10, uuid.uuid4(), [1], None, None)
    assert "ON CONFLICT (tenant_id, user_id, course_id, batch_id) DO NOTHING" in captured["sql"]
