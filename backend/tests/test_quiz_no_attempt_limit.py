"""Tenant LMS: the final quiz has no attempt limit, and a learner who has passed can preview the questions with answers."""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import models as m
from app import models as lm
from app.schemas.learning import QuizSubmitIn
from app.services import learning, quiz as quiz_service

# ids well away from the ones the shared `world` fixture seeds
Q1, Q2 = 950, 951


@pytest.fixture(autouse=True)
def sqlite_attempt_summary(monkeypatch):
    """The attempt summary uses Postgres' bool_or, which the SQLite test database does not have."""

    def summary(db, enrollment_id):
        rows = db.execute(
            select(lm.QuizAttempt.passed).where(
                lm.QuizAttempt.enrollment_id == enrollment_id, lm.QuizAttempt.module_id.is_(None), lm.QuizAttempt.is_active.is_(True)
            )
        ).all()
        return len(rows), any(r[0] for r in rows)

    def best(db, enrollment_id):
        rows = db.execute(
            select(lm.QuizAttempt.passed, lm.QuizAttempt.score_pct).where(
                lm.QuizAttempt.enrollment_id == enrollment_id, lm.QuizAttempt.module_id.is_(None), lm.QuizAttempt.is_active.is_(True)
            )
        ).all()
        return any(r[0] for r in rows), (float(max(r[1] for r in rows)) if rows else None)

    monkeypatch.setattr(quiz_service.repo, "final_attempt_summary", summary)
    monkeypatch.setattr(quiz_service.repo, "best_final_attempt", best)


@pytest.fixture()
def questions(db, world):
    db.add_all([
        m.QuizQuestion(id=Q1, course_id=world.live, text="Pick A", options=["A", "B"], correct_index=0, explanation="A is right"),
        m.QuizQuestion(id=Q2, course_id=world.live, text="Pick B", options=["A", "B"], correct_index=1),
    ])
    db.commit()


def _submit(ctx, enrollment_id, answers):
    return learning.submit_quiz(ctx, None, None, enrollment_id, QuizSubmitIn(answers=answers))


def test_a_learner_can_fail_more_than_three_times(learner, world, questions):
    ctx = learner(world.learner_a)
    for _ in range(5):  # the old limit was 3 attempts
        quiz = learning.get_quiz(ctx, world.enr_a)
        assert quiz.passed is False
        assert all(q.correct_indices is None for q in quiz.questions)  # answers are never leaked while the quiz is open
        assert _submit(ctx, world.enr_a, {str(Q1): 1, str(Q2): 0}).passed is False
    assert ctx.db.scalar(select(lm.QuizAttempt.id).where(lm.QuizAttempt.enrollment_id == world.enr_a).limit(1)) is not None


def test_responses_carry_no_attempt_counters(learner, world, questions):
    ctx = learner(world.learner_a)
    quiz = learning.get_quiz(ctx, world.enr_a).model_dump(by_alias=True)
    result = _submit(ctx, world.enr_a, {str(Q1): 1}).model_dump(by_alias=True)
    for body in (quiz, result):
        assert not {"attemptNo", "attemptsLeft"} & body.keys()


def test_after_passing_the_quiz_is_a_preview_with_the_answers(learner, world, questions):
    ctx = learner(world.learner_a)
    assert _submit(ctx, world.enr_a, {str(Q1): 0, str(Q2): 1}).passed is True
    quiz = learning.get_quiz(ctx, world.enr_a)
    assert quiz.passed is True
    by_id = {q.id: q for q in quiz.questions}
    assert set(by_id) == {Q1, Q2}
    assert by_id[Q1].correct_indices == [0] and by_id[Q1].explanation == "A is right"
    assert by_id[Q2].correct_indices == [1] and by_id[Q2].explanation is None


def test_a_passed_learner_cannot_submit_again(learner, world, questions):
    ctx = learner(world.learner_a)
    _submit(ctx, world.enr_a, {str(Q1): 0, str(Q2): 1})
    with pytest.raises(HTTPException) as e:
        _submit(ctx, world.enr_a, {str(Q1): 0, str(Q2): 1})
    assert e.value.status_code == 409 and "already been passed" in e.value.detail


def test_the_grant_attempt_route_is_gone(api, world):
    client = api(world.learner_a)
    assert client.post(f"/lms/enrollments/{world.enr_a}/grant-attempt").status_code in (404, 405)
