"""Turns the raw SCORM 1.2 values saved in `scorm_progress` into progress and score figures.

SCORM 1.2 has no "percent complete" field, so progress here means: modules the learner has finished
(status passed / completed / failed) out of the modules the package has. A package with one index.html
is one module, so its progress is 0% or 100%.
"""
from datetime import timezone
from typing import Any

from .rise_quiz import quiz_result

FINISHED = {"passed", "completed", "failed"}

# How far along each SCORM 1.2 status is. A finished module is never moved back to a lower one.
_STATUS_RANK = {"not attempted": 0, "browsed": 1, "incomplete": 2, "failed": 3, "completed": 4, "passed": 5}


def parse_score(raw: str) -> float | None:
    """`cmi.core.score.raw` is a free-text field; a number is stored, anything else (blank, "n/a") is None."""
    try:
        value = float((raw or "").strip())
    except ValueError:
        return None
    return value if value == value and abs(value) != float("inf") else None  # reject nan / inf


def _timespan_to_cs(value: str) -> int:
    """SCORM 1.2 CMITimespan (HHHH:MM:SS.SS) in hundredths of a second; 0 for anything unparseable."""
    try:
        clock, _, frac = (value or "").partition(".")
        h, m, sec = (int(part) for part in clock.split(":"))
        return ((h * 60 + m) * 60 + sec) * 100 + (int((frac + "0")[:2]) if frac else 0)
    except ValueError:
        return 0


def merge_save(row: Any, incoming: dict) -> None:
    """Apply the values the player posted onto a saved row without ever losing earlier achievement.

    Content is free to overwrite its own cmi data - many courses reset the status to "incomplete" or blank
    the score whenever they are opened again - but a learner who already finished a module must not lose
    that result (or the certificate that came with it) by replaying it. So:
      * a finished module keeps its best status (passed > completed > failed); it can still improve
        (failed -> completed) but never regress to incomplete / browsed / not attempted;
      * a blank score never erases a saved one, and once finished the best score is kept;
      * total time only ever grows (a stale tab cannot wind it back).
    Everything else (bookmark, suspend data, localStorage) is simply the latest value.
    """
    incoming = dict(incoming)
    new_status = incoming.pop("lesson_status", None)
    new_raw = incoming.pop("score_raw", None)
    new_time = incoming.pop("total_time", None)

    for field, value in incoming.items():
        setattr(row, field, value)

    if new_status is not None:
        if row.lesson_status in FINISHED and _STATUS_RANK[new_status] < _STATUS_RANK[row.lesson_status]:
            new_status = row.lesson_status
        row.lesson_status = new_status

    if new_raw is not None:
        new_score = parse_score(new_raw)
        keeps_saved = row.score is not None and (
            new_raw.strip() == "" or (row.lesson_status in FINISHED and new_score is not None and new_score < row.score)
        )
        if not keeps_saved:
            row.score_raw = new_raw

    if new_time is not None and _timespan_to_cs(new_time) >= _timespan_to_cs(row.total_time):
        row.total_time = new_time

    # The numeric score: the one the course sent, else (Rise never sends one) the quiz score in its saved state.
    row.score = parse_score(row.score_raw)
    if row.score is None and (quiz := quiz_result(row.suspend_data)) is not None:
        row.score = quiz.score


def _iso(dt) -> str | None:
    # naive UTC in the database (see utils.utcnow) - mark it so the browser doesn't read it as local time
    return dt.replace(tzinfo=timezone.utc).isoformat() if dt else None


def effective_score(row: Any) -> float | None:
    """`row.score`, or the Rise quiz score for a row saved before scores were read from suspend_data."""
    if row.score is not None:
        return row.score
    quiz = quiz_result(row.suspend_data)
    return quiz.score if quiz else None


def display_status(row: Any) -> str:
    """The row's status as a learner or admin should see it: Rise says "passed" after the last lesson even
    when its quiz was failed, so a finished status is shown as "failed" while the quiz is not passed."""
    if row.lesson_status in ("passed", "completed") and (quiz := quiz_result(row.suspend_data)) is not None and not quiz.passed:
        return "failed"
    return row.lesson_status


def module_report(row: Any, module_title: str | None) -> dict:
    return {
        "scoId": row.sco_id,
        "moduleTitle": module_title,
        "lessonStatus": display_status(row),
        "score": effective_score(row),
        "totalTime": row.total_time,
        "completedAt": _iso(row.completed_at),
        "updatedAt": _iso(row.updated_at),
    }


def learner_report(
    rows: list, modules: list[dict], single_module: bool, pass_score: int | None,
    course_mark_first: bool = False,
) -> dict:
    """One learner's overall progress on a package. `rows` are that learner's rows for the package.

    `course_mark_first` (My Learning): when the course has a pass score (not null, not 0) it alone decides pass/fail
    and the SCORM's own quiz (its pass mark and verdict) is not considered. With no course pass score the SCORM
    quiz decides. Off (the default), the SCORM quiz always wins, as the Kanvas side expects."""
    title_by_sco = {("" if single_module else mod["id"]): mod["title"] for mod in modules}
    total = len(modules)
    finished = sum(1 for r in rows if r.sco_id in title_by_sco and r.lesson_status in FINISHED)
    scores = [s for s in (effective_score(r) for r in rows) if s is not None]
    score = round(sum(scores) / len(scores), 2) if scores else None
    started = any(r.lesson_status != "not attempted" for r in rows)
    quizzes = [q for r in rows if r.sco_id in title_by_sco and (q := quiz_result(r.suspend_data)) is not None]
    # The pass mark is the course's own when it states one (a Rise quiz says e.g. 80), else the admin's setting.
    # In My Learning (`course_mark_first`) the order flips: a course pass score decides and the quiz is not considered.
    use_course_mark = course_mark_first and bool(pass_score)
    if not use_course_mark:
        quiz_marks = [q.passing for q in quizzes if q.passing is not None]
        pass_score = max(quiz_marks) if quiz_marks else pass_score
    passed = None if score is None or pass_score is None else score >= pass_score
    # Rise says "passed" once every lesson is done even if the quiz was failed; its own quiz verdict wins.
    if not use_course_mark and any(not q.passed for q in quizzes):
        passed = False
    all_finished = bool(total) and finished == total
    if all_finished:
        # Every module is done: the course is passed unless the content itself reported a failure, the
        # course's quiz was not passed, or the average score is below the course's pass mark. Only a
        # "completed" course earns a certificate.
        failed = passed is False or any(r.lesson_status == "failed" for r in rows if r.sco_id in title_by_sco)
        status = "failed" if failed else "completed"
    else:
        status = "in progress" if started else "not started"
    return {
        "modulesTotal": total,
        "modulesFinished": finished,
        "progressPercent": round(100 * finished / total) if total else 0,
        "status": status,
        "score": score,
        "passed": passed,
        "passScore": pass_score,
        "modules": [module_report(r, title_by_sco.get(r.sco_id)) for r in rows],
    }
