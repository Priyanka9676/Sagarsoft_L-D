"""Tenant LMS: deleting a quiz question of a course the tenant created (DELETE /lms/authoring/courses/{id}/quiz-questions/{qid})."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app import models as lm
from app.services import authoring as service

TENANT_Q, PLATFORM_Q = 900, 901


@pytest.fixture()
def questions(db, world):
    db.add_all([
        m.QuizQuestion(id=TENANT_Q, course_id=world.tenant_made, text="Tenant question?", options=["A", "B"], correct_index=0),
        m.QuizQuestion(id=PLATFORM_Q, course_id=world.live, text="Platform question?", options=["A", "B"], correct_index=1),
    ])
    db.commit()


def test_deletes_a_question_of_an_own_course_and_audits_it(learner, world, questions):
    ctx = learner(world.learner_a)  # acme created `tenant_made`
    service.delete_quiz_question(ctx, None, world.tenant_made, TENANT_Q)
    assert ctx.db.get(m.QuizQuestion, TENANT_Q) is None
    entry = ctx.db.scalar(select(lm.LmsAuditLog).where(lm.LmsAuditLog.action == "quiz_question_deleted"))
    assert entry is not None and entry.entity_id == str(TENANT_Q) and entry.tenant_id == world.acme


def test_another_tenant_cannot_delete_it(learner, world, questions):
    ctx = learner(world.learner_c)  # beta
    with pytest.raises(HTTPException) as e:
        service.delete_quiz_question(ctx, None, world.tenant_made, TENANT_Q)
    assert e.value.status_code == 404
    assert ctx.db.get(m.QuizQuestion, TENANT_Q) is not None


def test_platform_course_questions_cannot_be_deleted(learner, world, questions):
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.delete_quiz_question(ctx, None, world.live, PLATFORM_Q)
    assert e.value.status_code == 404
    assert ctx.db.get(m.QuizQuestion, PLATFORM_Q) is not None


def test_question_must_belong_to_the_course_in_the_url(learner, world, questions):
    ctx = learner(world.learner_a)
    with pytest.raises(HTTPException) as e:
        service.delete_quiz_question(ctx, None, world.tenant_made, PLATFORM_Q)
    assert e.value.status_code == 404
    assert ctx.db.get(m.QuizQuestion, PLATFORM_Q) is not None
