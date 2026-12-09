"""Reads an Articulate Rise course's quiz result out of the SCORM `suspend_data` it saved.

Rise reports `passed` to the LMS once every lesson is finished - whatever the learner scored on the quiz -
and never sends the score through `cmi.core.score.raw`. Its own record of the quiz lives only in
`suspend_data`, as an LZW-compressed JSON document: `{"v":3,"d":[<codes>]}` (codes < 256 are literal
characters, codes >= 256 point at phrases built up while decoding). The quiz lesson in that JSON looks like
`{"s": 33, "ps": 80, "pq": false, "qd": true, "a": 22, ...}` - score, passing score, passed?, done, attempts.
`pq` can be missing (seen on a failed quiz: `{"s": 13, "ps": 80, "qd": true, "a": 7}`); the verdict is then s >= ps.

Anything that is not that format (another authoring tool, plain text, damaged data) yields None: the caller
then falls back to the SCORM values alone, exactly as before.
"""
import json
from dataclasses import dataclass

_MAX_DECODED_CHARS = 2_000_000  # a crafted code list can expand enormously; real Rise state is ~10-30 KB


@dataclass(frozen=True)
class QuizResult:
    score: float  # percent the learner scored (the latest attempt)
    passing: float | None  # the quiz's own pass mark, when it says
    passed: bool


def _lzw_decode(codes: list) -> str | None:
    phrases: dict[int, str] = {}
    out: list[str] = []
    total = 0
    prev = ""
    for code in codes:
        if not isinstance(code, int) or isinstance(code, bool) or code < 0:
            return None
        if code < 256:
            cur = chr(code)
        elif code in phrases:
            cur = phrases[code]
        elif code == 256 + len(phrases) and prev:  # the phrase being defined right now
            cur = prev + prev[0]
        else:
            return None
        total += len(cur)
        if total > _MAX_DECODED_CHARS:
            return None
        out.append(cur)
        if prev:
            phrases[256 + len(phrases)] = prev + cur[0]
        prev = cur
    return "".join(out)


def _state(suspend_data: str) -> dict | None:
    if not suspend_data.startswith('{"v":3,"d":['):  # cheap guard: most rows are not Rise's format
        return None
    try:
        codes = json.loads(suspend_data).get("d")
        text = _lzw_decode(codes) if isinstance(codes, list) else None
        state = json.loads(text) if text else None
    except (ValueError, AttributeError, RecursionError):
        return None
    return state if isinstance(state, dict) else None


def _number(value) -> float | None:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def quiz_result(suspend_data: str | None) -> QuizResult | None:
    """The learner's quiz outcome from Rise suspend_data, or None if there is no (readable) quiz result.
    A course with several quizzes is passed only if every one is, and scored as their average."""
    state = _state(suspend_data or "")
    lessons = ((state or {}).get("progress") or {}).get("lessons")
    if not isinstance(lessons, dict):
        return None
    # A quiz lesson carries its score `s` and either the verdict `pq` or its pass mark `ps`. Rise leaves `pq` out until
    # the quiz has been passed (a failed attempt has {"s": 13, "ps": 80, "qd": true, "a": 7} and no `pq`), so a lesson
    # with a score and a pass mark is a quiz too, and its verdict is the score against that mark.
    quizzes = [
        lesson for lesson in lessons.values()
        if isinstance(lesson, dict) and _number(lesson.get("s")) is not None
        and (isinstance(lesson.get("pq"), bool) or _number(lesson.get("ps")) is not None)
    ]
    if not quizzes:
        return None
    passing = [p for p in (_number(q.get("ps")) for q in quizzes) if p is not None]
    return QuizResult(
        score=round(sum(q["s"] for q in quizzes) / len(quizzes), 2),
        passing=max(passing) if passing else None,
        passed=all(_quiz_passed(q) for q in quizzes),
    )


def _quiz_passed(quiz: dict) -> bool:
    """The quiz's own verdict (`pq`) when it states one, else whether its score reached its pass mark."""
    if isinstance(quiz.get("pq"), bool):
        return quiz["pq"]
    return quiz["s"] >= quiz["ps"]
