"""Tenant LMS course authoring: a duplicate name or code is looked for among the courses of the tenant that is authoring
only. Kanvas's courses and other tenants' courses never block it (and never leak through a 409)."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app.services import authoring as service
from app.schemas.courses import CourseIn, CourseUpdate


def new_course(name="Fire Safety", **extra) -> CourseIn:
    return CourseIn(name=name, category="Organization-wide", **extra)


def test_the_same_name_twice_in_one_tenant_is_refused(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course())
    with pytest.raises(HTTPException) as err:
        service.create_course(ctx, None, new_course("  fire safety "))  # case and surrounding spaces do not matter
    assert err.value.status_code == 409


def test_the_same_code_twice_in_one_tenant_is_refused(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course("One", code="FS-1"))
    with pytest.raises(HTTPException) as err:
        service.create_course(ctx, None, new_course("Two", code="fs-1"))
    assert err.value.status_code == 409


def test_another_tenant_may_use_the_same_name(learner, world):
    service.create_course(learner(world.learner_a), None, new_course())
    other = service.create_course(learner(world.learner_c), None, new_course())
    assert (other.name, other.tenant_creator_id) == ("Fire Safety", world.beta)


def test_a_kanvas_course_does_not_block_a_tenant_name(learner, world):
    ctx = learner(world.learner_a)
    platform = ctx.db.get(m.Course, world.live)
    assert service.create_course(ctx, None, new_course(platform.name)).name == platform.name


def test_another_tenant_or_kanvas_may_use_the_same_code(learner, world):
    ctx = learner(world.learner_a)
    kanvas_code = ctx.db.get(m.Course, world.live).code
    mine = service.create_course(ctx, None, new_course("Mine", code=kanvas_code))  # Kanvas already uses it
    theirs = service.create_course(learner(world.learner_c), None, new_course("Theirs", code=kanvas_code))  # so does acme now
    assert (mine.code, theirs.code) == (kanvas_code, kanvas_code)
    assert (mine.tenant_creator_id, theirs.tenant_creator_id) == (world.acme, world.beta)


def test_a_rename_is_checked_within_the_tenant_only(learner, world):
    ctx = learner(world.learner_a)
    service.create_course(ctx, None, new_course("Fire Safety"))
    mine = service.create_course(ctx, None, new_course("First Aid"))
    service.create_course(learner(world.learner_c), None, new_course("Hazmat"))
    service.update_course(ctx, None, mine.id, CourseUpdate(name="Hazmat"))  # beta's course has that name: fine
    with pytest.raises(HTTPException) as err:
        service.update_course(ctx, None, mine.id, CourseUpdate(name="fire safety"))
    assert err.value.status_code == 409
    assert ctx.db.scalars(select(m.Course.name).where(m.Course.id == mine.id)).one() == "Hazmat"


def test_saving_a_course_under_its_own_name_is_not_a_duplicate(learner, world):
    ctx = learner(world.learner_a)
    mine = service.create_course(ctx, None, new_course("First Aid"))
    service.update_course(ctx, None, mine.id, CourseUpdate(name="First Aid", description="updated"))
