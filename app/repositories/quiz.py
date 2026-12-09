"""Final-assessment quiz queries: the question pool and the attempt counters of an enrolment."""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import QuizQuestion, QuizAttempt


def questions_by_category(db: Session, course_id: int, category: str) -> list[QuizQuestion]:
    return list(
        db.scalars(
            select(QuizQuestion).where(QuizQuestion.course_id == course_id, QuizQuestion.category == category).order_by(QuizQuestion.id)
        )
    )


def questions_by_ids(db: Session, course_id: int, question_ids: list[int]) -> list[QuizQuestion]:
    """The given questions of the course, in the order of `question_ids` (a question deleted since is simply absent)."""
    if not question_ids:
        return []
    found = {
        q.id: q
        for q in db.scalars(select(QuizQuestion).where(QuizQuestion.course_id == course_id, QuizQuestion.id.in_(question_ids)))
    }
    return [found[i] for i in question_ids if i in found]


def passing_final_attempt(db: Session, enrollment_id: int) -> QuizAttempt | None:
    """The learner's earliest passing final-assessment attempt (the one the answer preview is built from)."""
    return db.scalars(
        select(QuizAttempt)
        .where(
            QuizAttempt.enrollment_id == enrollment_id, QuizAttempt.module_id.is_(None), QuizAttempt.is_active.is_(True),
            QuizAttempt.passed.is_(True),
        )
        .order_by(QuizAttempt.attempt_no).limit(1)
    ).first()


def final_attempt_summary(db: Session, enrollment_id: int) -> tuple[int, bool]:
    """(attempts used, passed at least once) over the enrolment's active final-assessment attempts
    (module attempts, `module_id` set, are not counted)."""
    used, passed = db.execute(
        select(func.count(), func.coalesce(func.bool_or(QuizAttempt.passed), False)).where(
            QuizAttempt.enrollment_id == enrollment_id, QuizAttempt.module_id.is_(None), QuizAttempt.is_active.is_(True)
        )
    ).one()
    return int(used), bool(passed)


def question_count(db: Session, course_id: int, category: str) -> int:
    return db.scalar(
        select(func.count()).select_from(QuizQuestion).where(QuizQuestion.course_id == course_id, QuizQuestion.category == category)
    ) or 0


def best_final_attempt(db: Session, enrollment_id: int) -> tuple[bool, float | None]:
    """(passed at least once, best score %) over the enrolment's active final-assessment attempts."""
    passed, best = db.execute(
        select(func.bool_or(QuizAttempt.passed), func.max(QuizAttempt.score_pct)).where(
            QuizAttempt.enrollment_id == enrollment_id, QuizAttempt.module_id.is_(None), QuizAttempt.is_active.is_(True)
        )
    ).one()
    return bool(passed), float(best) if best is not None else None
