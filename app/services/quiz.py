"""Final-assessment quiz: deterministic question selection per (enrolment, submission), grading, answer preview.

There is no limit on quiz attempts: a learner may retake the quiz until they pass. The submission number is still
counted internally because it seeds the question selection (see below) and keeps `quiz_attempts` rows unique.

"The server stores the served order": the order is derived from HMAC(KANVAS_LMS_JWT_SECRET, enrollment:submission), so the
same submission always serves the same questions in the same order and submit recomputes it - nothing the client
sends can change which questions count. The served order is persisted in `quiz_attempts.question_ids` on submit.
"""
from __future__ import annotations

import hashlib
import hmac
import random
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy.orm import Session

from ..models import Course, QuizQuestion, Enrollment
from ..core.config import get_settings
from ..repositories import quiz as repo
from .learning_progress import FINAL_CATEGORY

DEFAULT_PASS_SCORE = 70


def pass_score(course: Course) -> int:
    return course.pass_score if course.pass_score is not None else DEFAULT_PASS_SCORE


def pool(db: Session, course_id: int) -> list[QuizQuestion]:
    return repo.questions_by_category(db, course_id, FINAL_CATEGORY)


def _seed(enrollment_id: int, attempt_no: int) -> int:
    digest = hmac.new(get_settings().lms_jwt_secret.encode(), f"quiz:{enrollment_id}:{attempt_no}".encode(), hashlib.sha256).digest()
    return int.from_bytes(digest[:8], "big")


def served_questions(all_questions: list[QuizQuestion], course: Course, enrollment_id: int, attempt_no: int) -> list[QuizQuestion]:
    n = len(all_questions)
    raw = (course.quiz_question_count or "").strip().lower()
    if raw.isdigit() and 0 < int(raw) < n:
        n = int(raw)
    rng = random.Random(_seed(enrollment_id, attempt_no))
    chosen = rng.sample(all_questions, n)
    rng.shuffle(chosen)
    return chosen


@dataclass
class AttemptState:
    """What the learner has submitted so far. Only used internally now: `next_no` seeds the question selection."""

    used: int
    passed: bool

    @property
    def next_no(self) -> int:
        return self.used + 1


def attempt_state(db: Session, enrollment: Enrollment) -> AttemptState:
    used, passed = repo.final_attempt_summary(db, enrollment.id)
    return AttemptState(used=used, passed=passed)


def is_multiple(q: QuizQuestion) -> bool:
    return q.type == "multi choice"


def correct_indices(q: QuizQuestion) -> list[int]:
    """Every correct option index. Kanvas stores them in `correct_indices` for "multi choice" questions only; the
    other types ("single choice", "true false") have exactly one, in `correct_index`."""
    if is_multiple(q) and q.correct_indices:
        return sorted(set(q.correct_indices))
    return [q.correct_index]


def _is_correct(q: QuizQuestion, answer: int | list[int] | None) -> bool:
    """Exact match with the correct set: a multi choice question needs every correct option and no other (no partial
    credit); a single-answer question accepts one option, bare or as a one-element list."""
    if answer is None:
        return False
    picked = answer if isinstance(answer, list) else [answer]
    return sorted(set(picked)) == correct_indices(q) and (is_multiple(q) or len(picked) == 1)


def grade(questions: list[QuizQuestion], answers: dict[str, int | list[int]]) -> tuple[int, int, Decimal]:
    """(total_marks, scored_marks, score_pct). Unanswered questions score 0."""
    total = sum(max(1, q.marks or 1) for q in questions)
    scored = sum(max(1, q.marks or 1) for q in questions if _is_correct(q, answers.get(str(q.id))))
    pct = Decimal(scored * 100) / Decimal(total) if total else Decimal(0)
    return total, scored, pct.quantize(Decimal("0.01"))
