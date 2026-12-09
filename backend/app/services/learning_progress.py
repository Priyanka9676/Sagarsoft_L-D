"""SCORM progress saving and the enrolment completion rule.

The SCORM merge rules are the Kanvas ones (`app/services/scorm_progress.merge_save` / `learner_report`, imported
unchanged): a finished status never regresses, the best score is kept, total time only grows. Pass mark: when the
course has a pass score it alone is the mark and completion is not held back; when it has none (null or 0) the SCORM's
own score / quiz must pass before a package counts as completed (`package_finished(..., enforce=True)`).

Completion rule for an enrolment:
  * every active course module is completed (`module_progress`; a SCORM module counts once all of its package's
    modules are finished), if the course has modules - a course without modules but with a course-level
    SCORM package keeps the package-based maths - AND
  * the final-assessment quiz is passed, if the course has quiz questions in the "Final Assessment" category;
  * a course with neither is not auto-completed (there is nothing to measure).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..models import Course, ScormPackage, Enrollment, LmsCertificate, LmsScormProgress, LmsUser, ModuleProgress
from .rise_quiz import quiz_result
from .scorm_progress import FINISHED, learner_report, merge_save
from ..core.utils import utcnow
from ..core.enums import EnrollmentStatus, LessonStatus, ModuleProgressStatus
from ..repositories import content as content_repo, learning as repo, quiz as quiz_repo
from .certificates import issue_certificate

FINAL_CATEGORY = "Final Assessment"


def package_modules(pkg: ScormPackage) -> list[dict]:
    return pkg.modules or [{"id": "", "title": pkg.title or "Course", "href": pkg.launch_file}]


def sco_key(modules: list[dict], module_id: str) -> str:
    """Single-module packages always use sco_id '' (same convention as Kanvas)."""
    return module_id if len(modules) > 1 else ""


def course_packages(db: Session, course: Course) -> list[ScormPackage]:
    ids = []
    if course.scorm_package_id:
        ids.append(course.scorm_package_id)
    ids += [pid for pid in content_repo.module_package_ids(db, course.id) if pid not in ids]
    if not ids:
        return []
    by_id = content_repo.scorm_packages_by_ids(db, ids)
    return [by_id[i] for i in ids if i in by_id]


def to_player_dict(row: LmsScormProgress) -> dict:
    return {
        "scoId": row.sco_id, "lessonLocation": row.lesson_location, "lessonStatus": str(row.lesson_status.value if hasattr(row.lesson_status, "value") else row.lesson_status),
        "scoreRaw": row.score_raw, "scoreMin": row.score_min, "scoreMax": row.score_max, "totalTime": row.total_time,
        "suspendData": row.suspend_data, "localStorage": row.local_storage,
        # when the server last stored this row (naive UTC -> epoch ms), so the player can tell whether its own
        # browser-side backup is newer (a save that was lost while the learner was leaving)
        "savedAt": int(row.modified_at.replace(tzinfo=timezone.utc).timestamp() * 1000) if row.modified_at else 0,
    }


def get_row(db: Session, enrollment_id: int, package_id: str, sco_id: str) -> LmsScormProgress | None:
    return content_repo.active_progress_row(db, enrollment_id, package_id, sco_id)


_FIELDS = {
    "lesson_location": "lesson_location", "score_raw": "score_raw", "score_min": "score_min", "score_max": "score_max",
    "total_time": "total_time", "suspend_data": "suspend_data", "local_storage": "local_storage",
}


def _status_value(row: LmsScormProgress) -> str:
    return str(getattr(row.lesson_status, "value", row.lesson_status))


def is_noop_save(row: LmsScormProgress | None, values: dict) -> bool:
    """True when `values` (one player save) would leave the stored row exactly as it is - the common case for
    repeated commits - so the request can be answered without locking or evaluating anything."""
    if row is None:
        return False
    for key in _FIELDS:
        if values.get(key) is not None and getattr(row, key) != values[key]:
            return False
    status = values.get("lesson_status")
    return status is None or _status_value(row) == LessonStatus(status).value


def scorm_row_state(row: LmsScormProgress | None) -> tuple | None:
    """Everything a player save can change on a row, to tell afterwards whether the save changed anything."""
    if row is None:
        return None
    return (
        _status_value(row), row.lesson_location, row.score_raw, row.score_min, row.score_max, row.score, row.total_time,
        row.suspend_data, row.local_storage, row.quiz_score, row.quiz_pass_score, row.quiz_passed,
    )


def capture_quiz_result(row: LmsScormProgress) -> None:
    """Store the quiz score, the quiz's own pass mark and the verdict read from the content's saved state. A save
    without a readable quiz leaves the stored result alone (content may reset its state when reopened)."""
    quiz = quiz_result(row.suspend_data)
    if quiz is not None:
        row.quiz_score, row.quiz_pass_score, row.quiz_passed = quiz.score, quiz.passing, quiz.passed


def save_scorm_values(db: Session, enrollment: Enrollment, package_id: str, sco_id: str, values: dict) -> tuple[LmsScormProgress, bool]:
    """Idempotent merge of one player save. The enrolment row must already be locked by the caller
    (`SELECT ... FOR UPDATE`), which serialises concurrent saves of the same learner/course.

    Returns (row, significant): `significant` is False when only the bookmark / time / suspend_data / localStorage moved, i.e.
    nothing that can change module status, score or progress, so the caller may skip `evaluate`."""
    row = content_repo.locked_progress_row(db, enrollment.id, package_id, sco_id)
    created = row is None
    if created:  # first save of this module: the common (existing-row) path costs one query less
        now = utcnow()
        content_repo.insert_progress_if_absent(
            db,
            dict(
                tenant_id=enrollment.tenant_id, enrollment_id=enrollment.id, package_id=package_id, sco_id=sco_id,
                lesson_location="", lesson_status=LessonStatus.NOT_ATTEMPTED.value, score_raw="", score_min="", score_max="",
                total_time="0000:00:00.00", suspend_data="", is_active=True, created_at=now, modified_at=now,
                created_by=enrollment.user_id, updated_by=enrollment.user_id,
            ),
        )
        row = content_repo.locked_progress_row(db, enrollment.id, package_id, sco_id)
    # what progress depends on: the status, the score and the quiz result (read from suspend_data). A save that only
    # moves bookmark / time / suspend_data / localStorage cannot change progress, so it skips the evaluation.
    before = (_status_value(row), row.score_raw, row.quiz_score, row.quiz_pass_score, row.quiz_passed)
    incoming = {k: v for k, v in values.items() if k in _FIELDS and v is not None}
    status = values.get("lesson_status")
    if status is not None:
        incoming["lesson_status"] = LessonStatus(status).value
    # merge_save compares plain strings; the stored enum member compares equal to its value
    merge_save(row, incoming)
    capture_quiz_result(row)
    if row.lesson_status in FINISHED and row.completed_at is None:
        row.completed_at = utcnow()
    row.updated_by = enrollment.user_id
    db.flush()
    significant = created or before != (_status_value(row), row.score_raw, row.quiz_score, row.quiz_pass_score, row.quiz_passed)
    return row, significant


@dataclass
class Evaluation:
    status: EnrollmentStatus
    progress_pct: int
    newly_completed: bool
    certificate: LmsCertificate | None
    certificate_is_new: bool


def _best_quiz(db: Session, enrollment_id: int) -> tuple[bool, float | None]:
    return quiz_repo.best_final_attempt(db, enrollment_id)


def final_question_count(db: Session, course_id: int) -> int:
    return quiz_repo.question_count(db, course_id, FINAL_CATEGORY)


def module_status(row: ModuleProgress | None) -> str:
    """not_started | in_progress | completed. A missing row, or a NULL status, is "not_started" (never stored)."""
    if row is None or row.status is None:
        return "not_started"
    return str(getattr(row.status, "value", row.status))


def is_module_completed(row: ModuleProgress | None) -> bool:
    return row is not None and row.is_active and row.completed_at is not None


def mark_module_completed(row: ModuleProgress, actor_id: int) -> bool:
    """Idempotent: completed_at is only stamped once. Returns True when the row was not completed before."""
    now = utcnow()
    first = row.completed_at is None
    row.status = ModuleProgressStatus.COMPLETED
    if first:
        row.completed_at = now
    row.last_accessed_at = now
    row.updated_by = actor_id
    return first


def _report(rows: list[LmsScormProgress], mods: list[dict], course: Course) -> dict:
    """The package report with My Learning's pass-mark rule: the course's pass score decides when it has one, else
    the quiz inside the SCORM does."""
    return learner_report(rows, mods, len(mods) == 1, course.pass_score, course_mark_first=True)


def package_finished(report: dict, enforce: bool = False) -> bool:
    """True when every module of the package is finished. The report's own status is not used. With `enforce` (the
    course has no pass score of its own) a package whose SCORM score / quiz is known to be failing is not finished
    either; no score and no quiz (`passed` is None) never holds completion back."""
    finished = report["modulesTotal"] > 0 and report["modulesFinished"] == report["modulesTotal"]
    return finished and not (enforce and report["passed"] is False)


def package_completed(db: Session, enrollment: Enrollment, course: Course, package_id: str | None) -> bool:
    """True when this learner has finished the whole SCORM package. When the course has a pass score it alone is the
    pass mark and does not hold completion back; with none (null or 0) the SCORM's own score must pass."""
    if not package_id:
        return False
    pkg = content_repo.scorm_package(db, package_id)
    if pkg is None:
        return False
    mods = package_modules(pkg)
    rows = list(content_repo.progress_by_sco(db, enrollment.id, package_id).values())
    return package_finished(_report(rows, mods, course), enforce=not course.pass_score)


@dataclass
class _Units:
    total: int
    finished: int
    all_done: bool
    has_content: bool
    started: bool
    scores: list


def _progress_units(db: Session, enrollment: Enrollment, course: Course) -> _Units:
    """Completion units of the course: its active modules (finished per module_progress or, for SCORM modules,
    per the package report); the course-level package, when no module carries it, is one more unit. A course
    without modules falls back to the package maths (SCO level). Also reports whether the learner has started."""
    modules = repo.course_active_modules(db, course.id)
    mp = {r.module_id: r for r in repo.module_progress_rows(db, enrollment.id)}
    packages = course_packages(db, course)
    scorm_rows = content_repo.active_progress_rows(db, enrollment.id)
    enforce = not course.pass_score  # no course pass score: the SCORM's own score must pass
    reports: dict[str, dict] = {}
    for pkg in packages:
        mods = package_modules(pkg)
        reports[pkg.id] = _report([r for r in scorm_rows if r.package_id == pkg.id], mods, course)
    started = any(r["status"] != "not started" for r in reports.values()) or any(module_status(r) != "not_started" for r in mp.values())
    scores = [r["score"] for r in reports.values() if r["score"] is not None]

    if modules:
        finished = sum(1 for m in modules if is_module_completed(mp.get(m.id)))  # only Complete finishes a module
        total = len(modules)
        covered = {m.scorm_package_id for m in modules if m.scorm_package_id}
        if course.scorm_package_id and course.scorm_package_id not in covered and course.scorm_package_id in reports:
            total += 1
            finished += package_finished(reports[course.scorm_package_id], enforce)
        return _Units(total, finished, finished == total, True, started, scores)
    total = sum(r["modulesTotal"] for r in reports.values())
    finished = sum(r["modulesFinished"] for r in reports.values())
    all_done = bool(reports) and all(package_finished(r, enforce) for r in reports.values())
    return _Units(total, finished, all_done, bool(packages), started, scores)


def evaluate(db: Session, enrollment: Enrollment, course: Course, user: LmsUser) -> Evaluation:
    """Recompute progress/status from the stored rows; start/complete the enrolment and issue the certificate.
    Progress never decreases and a completed enrolment never reopens."""
    if enrollment.status == EnrollmentStatus.COMPLETED:  # nothing below can change a completed enrolment
        return Evaluation(enrollment.status, enrollment.progress_pct, False, None, False)
    units = _progress_units(db, enrollment, course)
    has_quiz = final_question_count(db, course.id) > 0
    quiz_passed, best_quiz = _best_quiz(db, enrollment.id) if has_quiz else (False, None)
    started = units.started or (has_quiz and best_quiz is not None)

    done = (units.has_content or has_quiz) and (units.all_done or not units.has_content) and (quiz_passed or not has_quiz)
    pct = round(100 * units.finished / units.total) if units.total else 0
    if done:
        pct = 100
    elif has_quiz and not quiz_passed:
        pct = min(pct, 99)

    newly_completed = False
    cert, cert_new = None, False
    if enrollment.status != EnrollmentStatus.COMPLETED:
        if done:
            enrollment.status, enrollment.completed_at, newly_completed = EnrollmentStatus.COMPLETED, utcnow(), True
        elif started and enrollment.status == EnrollmentStatus.ENROLLED:
            enrollment.status = EnrollmentStatus.IN_PROGRESS
        if started and enrollment.started_at is None:
            enrollment.started_at = utcnow()
        enrollment.progress_pct = max(enrollment.progress_pct, pct)
        if newly_completed:
            score = best_quiz if best_quiz is not None else (sum(units.scores) / len(units.scores) if units.scores else None)
            cert, cert_new = issue_certificate(db, enrollment, user, course, score)
    enrollment.updated_by = user.id
    db.flush()
    return Evaluation(enrollment.status, enrollment.progress_pct, newly_completed, cert, cert_new)


def resume_module_id(items: list[dict]) -> int | None:
    """The in-progress module with the latest last_accessed_at, else the first not-completed module (by order),
    else the last module. `items` are in course order."""
    if not items:
        return None
    started = [i for i in items if i["status"] == "in_progress"]
    if started:
        return max(started, key=lambda i: i.get("last_accessed_at") or datetime.min)["module_id"]
    for i in items:
        if i["status"] != "completed":
            return i["module_id"]
    return items[-1]["module_id"]


def course_modules_report(db: Session, enrollment: Enrollment, course: Course) -> tuple[list[dict], int | None]:
    """(per active module status for GET /enrollments/{id}/progress, resumeModuleId)."""
    modules = repo.course_active_modules(db, course.id)
    mp = {r.module_id: r for r in repo.module_progress_rows(db, enrollment.id)}
    # two queries for all SCORM modules together, instead of two per module
    package_ids = list(dict.fromkeys(m.scorm_package_id for m in modules if m.scorm_package_id))
    packages = content_repo.scorm_packages_by_ids(db, package_ids) if package_ids else {}
    rows_by_package = content_repo.progress_rows_by_package(db, enrollment.id, list(packages))
    out = []
    for m in modules:
        row = mp.get(m.id)
        status_ = module_status(row)
        quiz: dict = {}
        if m.scorm_package_id:  # SCORM module: derive from its package, not only from module_progress
            pkg = packages.get(m.scorm_package_id)
            if pkg is not None:
                mods = package_modules(pkg)
                rows = rows_by_package[pkg.id]
                rep = _report(rows, mods, course)
                # the pass mark in use: the course's when it has one, else the one the SCORM content states
                quiz = {"scorm_score": rep["score"], "scorm_pass_score": rep["passScore"], "scorm_passed": rep["passed"]}
                if status_ == "not_started" and rep["status"] != "not started":
                    status_ = "in_progress"  # attempted; it is completed only by the learner's Complete
        out.append({
            **quiz,
            "module_id": m.id, "order": m.order, "title": m.title, "type": m.type, "status": status_,
            "video_position_seconds": row.video_position_seconds if row else None,
            "completed_at": row.completed_at if row and status_ == "completed" else None,
            "last_accessed_at": row.last_accessed_at if row else None,
        })
    return out, resume_module_id(out)


def modules_report(db: Session, enrollment: Enrollment, course: Course) -> list[dict]:
    """Per-package progress summary for GET /enrollments/{id}/progress."""
    packages = course_packages(db, course)
    rows = content_repo.active_progress_rows(db, enrollment.id)
    out = []
    for pkg in packages:
        mods = package_modules(pkg)
        rep = _report([r for r in rows if r.package_id == pkg.id], mods, course)
        out.append({"packageId": pkg.id, "title": pkg.title, **{k: rep[k] for k in ("modulesTotal", "modulesFinished", "progressPercent", "status", "score", "passed", "passScore")}, "modules": rep["modules"]})
    return out
