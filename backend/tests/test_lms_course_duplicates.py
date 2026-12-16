"""Course authoring: a course name and a course code are unique among all the courses."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.services import authoring as service
from app.schemas.courses import CourseIn, CourseUpdate


def new_course(name="Fire Safety", **extra) -> CourseIn:
    return CourseIn(name=name, category="Technical", level="Foundation", delivery_mode="Self-paced", **extra)


def test_the_same_name_twice_is_refused(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course())
    with pytest.raises(HTTPException) as err:
        service.create_course(ctx, None, new_course("  fire safety "))  # case and surrounding spaces do not matter
    assert err.value.status_code == 409


def test_the_same_code_twice_is_refused(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course("One", code="FS-1"))
    with pytest.raises(HTTPException) as err:
        service.create_course(ctx, None, new_course("Two", code="fs-1"))
    assert err.value.status_code == 409


def test_saving_a_course_under_its_own_name_is_not_a_duplicate(learner, world):
    ctx = learner(world.learner_a)
    mine = service.create_course(ctx, None, new_course("First Aid"))
    service.update_course(ctx, None, mine.id, CourseUpdate(name="First Aid", description="updated"))


def test_a_name_or_code_of_an_existing_course_is_refused(learner, world):
    ctx = learner(world.learner_a)
    existing = ctx.db.get(m.Course, world.live)
    for name, code in ((existing.name, None), ("Brand New", existing.code)):
        with pytest.raises(HTTPException) as err:
            service.create_course(ctx, None, new_course(name, code=code))
        assert err.value.status_code == 409


def test_a_rename_is_checked_against_every_course(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course("Fire Safety"))
    mine = service.create_course(ctx, None, new_course("First Aid"))
    with pytest.raises(HTTPException) as err:
        service.update_course(ctx, None, mine.id, CourseUpdate(name="fire safety"))
    assert err.value.status_code == 409
    assert ctx.db.scalars(select(m.Course.name).where(m.Course.id == mine.id)).one() == "First Aid"
