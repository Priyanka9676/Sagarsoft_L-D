"""Learner self-service use cases (own data only): My Learning, progress, quiz, certificate details, feedback."""
from __future__ import annotations

from fastapi import BackgroundTasks, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError

from ..core.constants import EXPORT_COMPANY_NAME
from ..core.utils import fmt_datetime, utcnow
from ..core.enums import AuditOutcome, EnrollmentStatus, ModuleProgressStatus, OverallRating
from ..models import CourseFeedback, LmsCertificate, QuizAttempt
from ..repositories import learning as repo, quiz as quiz_repo
from ..repositories.scope import find_course, can_review, is_expired, own_enrollment, find_user
from ..schemas.learning import (
    CertificateDetailOut, CourseModuleProgressOut, FeedbackCreatedOut, FeedbackIn, ModuleContentOut,
    ModuleEnrollmentOut, ModuleProgressIn, ModuleProgressOut, MyLearningItem, MyLearningOut, MyLearningStats,
    ProgressOut, QuizOut, QuizQuestionOut, QuizResultOut, QuizSubmitIn,
)
from ..core.security import AuthContext
from . import audit, learning_progress as lp, quiz as quiz_service
from .certificates import detail_out
from .content import check_enrollment_open, evaluate_and_notify
from .courses import cover_url
from ..notifications.services import events as notification_events
from .report_exports import export_filename, render_grid

TABS = ("not_started", "in_progress", "completed", "expired")  # the buckets: a course is in exactly one
ALL_TAB = "assigned"  # not a bucket: every course assigned to the learner (same as sending no tab)
_RATING_TO_ENUM = {
    5: OverallRating.EXCELLENT, 4: OverallRating.GOOD, 3: OverallRating.AVERAGE, 2: OverallRating.POOR, 1: OverallRating.VERY_POOR,
}


# ----------------------------------------------------------------------------------------- My Learning
def _tab_of(status_: EnrollmentStatus, expired: bool) -> str:
    if status_ == EnrollmentStatus.COMPLETED:
        return "completed"
    if expired:
        return "expired"
    return "in_progress" if status_ == EnrollmentStatus.IN_PROGRESS else "not_started"


def _items(ctx: AuthContext) -> tuple[list[tuple[str, MyLearningItem]], dict[str, int], float]:
    today = utcnow().date()
    out, counts, hours = [], {t: 0 for t in TABS}, 0.0
    for r in repo.my_learning_rows(ctx.db, ctx.user_id):
        e = r[0]
        expired = is_expired(e.status, r.end_date, today)
        tab = _tab_of(e.status, expired)
        counts[tab] += 1
        if tab == "completed" and r.duration_hours:
            hours += float(r.duration_hours)
        out.append(
            (
                tab,
                MyLearningItem(
                    enrollment_id=e.id, course_id=e.course_id, course_name=r.name, cover_image_url=cover_url(r.cover_image),
                    category=r.category, batch_name=r.batch_name,
                    start_date=r.start_date, end_date=r.end_date, due_date=r.due_date, assigned_at=e.created_at, completed_at=e.completed_at, status=e.status, progress_pct=e.progress_pct,
                    is_expired=expired, can_review=can_review(e.status, r.end_date, today), certificate_id=r.cert_id, certificate_number=r.cert_no, feedback_submitted=bool(r.feedback_done),
                    assessment_required=bool(r.pass_score),
                ),
            )
        )
    return out, counts, hours


def _stats(counts: dict[str, int], hours: float) -> MyLearningStats:
    """The cards at the top of My Learning (also written at the end of its Excel export, so the two always agree)."""
    total = sum(counts.values())
    return MyLearningStats(
        total=total, not_started=counts["not_started"], completed=counts["completed"], in_progress=counts["in_progress"],
        expired=counts["expired"], completion_pct=round(100 * counts["completed"] / total) if total else 0,
        hours_completed=round(hours, 2),
    )


def my_learning(ctx: AuthContext, tab: str | None) -> MyLearningOut:
    if tab is not None and tab != ALL_TAB and tab not in TABS:
        raise HTTPException(422, f"tab must be one of {', '.join((ALL_TAB, *TABS))}")
    rows, counts, hours = _items(ctx)
    everything = tab is None or tab == ALL_TAB
    return MyLearningOut(stats=_stats(counts, hours), items=[i for t, i in rows if everything or t == tab])


def my_learning_export(ctx: AuthContext) -> Response:
    rows, counts, hours = _items(ctx)
    stats = _stats(counts, hours)
    report = "My Learning"
    # Under the report name the learner is identified (name, role, email, code), then comes the download time and the table.
    # The batch is left out: it is an internal grouping the learner does not need in their own file.
    who = [
        f"User Name: {ctx.user.name}", f"Role: {ctx.role_name}",
        f"Email: {ctx.user.email or ''}", f"Code: {ctx.user.employee_code or ''}",
    ]
    grid = [
        [EXPORT_COMPANY_NAME], [report], *[[w] for w in who], [f"Downloaded: {fmt_datetime(utcnow())}"], [],
        ["Course", "Category", "Start", "End", "Due", "Status", "Progress %", "Expired", "Certificate No"],
        *[[
            i.course_name, i.category, i.start_date, i.end_date, i.due_date, i.status.value, i.progress_pct,
            "yes" if i.is_expired else "no", i.certificate_number,
        ] for _tab, i in rows],
    ]
    # The same figures as the cards on the My Learning page, after the table (and outside its filter). The export always
    # lists every assigned course whatever tab is open, and so do these.
    summary = [
        ["Summary"], ["Total", stats.total], ["Not Started", stats.not_started], ["In Progress", stats.in_progress],
        ["Completed", stats.completed], ["Expired", stats.expired], ["Completion Rate", stats.completion_pct],
    ]
    return render_grid(
        "xlsx", export_filename(report), grid, header_rows=(len(grid) - len(rows) - 1,), title=True, table=True, footer=summary,
    )


# ---------------------------------------------------------------------------------------------- progress
def _own_open_enrollment(ctx: AuthContext, enrollment_id: int, *, check_open: bool):
    e = own_enrollment(ctx.db, ctx.user, enrollment_id)
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Enrollment not found")
    course = find_course(ctx.db, e.course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if check_open:
        check_enrollment_open(ctx.db, e)
    return e, course


def _progress_out(ctx: AuthContext, e, course) -> ProgressOut:
    pkgs = lp.course_packages(ctx.db, course)
    row = lp.get_row(ctx.db, e.id, pkgs[0].id, "") if pkgs else None
    course_modules, resume_id = lp.course_modules_report(ctx.db, e, course)
    return ProgressOut(
        enrollment_id=e.id, status=e.status, progress_pct=e.progress_pct, modules=lp.modules_report(ctx.db, e, course),
        lesson_status=str(getattr(row.lesson_status, "value", row.lesson_status)) if row else None,
        lesson_location=row.lesson_location if row else None, total_time=row.total_time if row else None,
        score_raw=row.score_raw if row else None,
        course_modules=[CourseModuleProgressOut(**m) for m in course_modules], resume_module_id=resume_id,
    )


def get_progress(ctx: AuthContext, enrollment_id: int) -> ProgressOut:
    e, course = _own_open_enrollment(ctx, enrollment_id, check_open=False)
    return _progress_out(ctx, e, course)


# ---------------------------------------------------------------------------------------- module progress
def _active_module(ctx: AuthContext, course, module_id: int):
    module = repo.course_module(ctx.db, course.id, module_id)
    if module is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Module not found")
    return module


def _is_scorm_module(module) -> bool:
    return module.type == "scorm" or bool(module.scorm_package_id)


def put_module_progress(
    ctx: AuthContext, enrollment_id: int, module_id: int, body: ModuleProgressIn, background: BackgroundTasks
) -> ModuleProgressOut:
    """start / save (video position) / complete one module of the learner's own, open enrolment."""
    db = ctx.db
    e, course = _own_open_enrollment(ctx, enrollment_id, check_open=True)
    module = _active_module(ctx, course, module_id)
    if body.action == "save" and module.type != "video":
        raise HTTPException(status.HTTP_409_CONFLICT, "Position can only be saved for video modules")
    if body.action == "complete" and _is_scorm_module(module):
        # Complete & Next is allowed only once this learner has finished the SCORM content (checked server side)
        if not lp.package_completed(db, e, course, module.scorm_package_id or course.scorm_package_id):
            raise HTTPException(status.HTTP_409_CONFLICT, "Finish the SCORM content before completing this module")

    e = repo.lock_own_enrollment(db, ctx.user_id, e.id)  # serialises this learner's progress writes
    row = repo.upsert_module_progress(db, e, module.id, ctx.user_id)
    now = utcnow()
    changed = False
    if row.status is None:  # first event on this module (also the state of a freshly inserted row)
        row.status = ModuleProgressStatus.IN_PROGRESS
        changed = True
    row.last_accessed_at = now
    row.modified_by = ctx.user_id
    if body.video_position_seconds is not None and module.type == "video":
        row.video_position_seconds = body.video_position_seconds
    if body.action == "complete":
        changed = lp.mark_module_completed(row, ctx.user_id) or changed
    db.flush()
    if changed:  # a new status can start / progress / complete the enrolment
        evaluate_and_notify(db, ctx.user, e, course, background)
    out_modules, _ = lp.course_modules_report(db, e, course)
    ids = [m["module_id"] for m in out_modules]
    idx = ids.index(module.id) if module.id in ids else -1
    status_ = "completed" if lp.is_module_completed(row) else "in_progress"
    result = ModuleProgressOut(
        module_id=module.id, status=status_, video_position_seconds=row.video_position_seconds,
        completed_at=row.completed_at if status_ == "completed" else None,
        enrollment=ModuleEnrollmentOut(status=e.status, progress_pct=e.progress_pct),
        next_module_id=ids[idx + 1] if 0 <= idx < len(ids) - 1 else None,
        all_modules_completed=bool(out_modules) and all(m["status"] == "completed" for m in out_modules),
    )
    db.commit()
    return result


def get_module_content(ctx: AuthContext, enrollment_id: int, module_id: int) -> ModuleContentOut:
    """Learner-facing body of one module: authenticated, own and open enrolment, module of that course only."""
    e, course = _own_open_enrollment(ctx, enrollment_id, check_open=True)
    module = _active_module(ctx, course, module_id)
    row = repo.get_module_progress(ctx.db, e.id, module.id)
    status_ = lp.module_status(row)
    return ModuleContentOut(
        id=module.id, order=module.order, title=module.title, type=module.type, duration=module.duration,
        content=module.content or "",
        # public Kanvas route; the file names are uuid4 hex, so they are unguessable (see app/routers/course_modules.py)
        media_url=f"/course-modules/media/{module.media}" if module.media else None,
        has_scorm=_is_scorm_module(module), status=status_,
        video_position_seconds=row.video_position_seconds if row else None,
    )


# ------------------------------------------------------------------------------------------------- quiz
def get_quiz(ctx: AuthContext, enrollment_id: int) -> QuizOut:
    db = ctx.db
    e, course = _own_open_enrollment(ctx, enrollment_id, check_open=True)
    questions = quiz_service.pool(db, course.id)
    if not questions:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This course has no assessment")
    state = quiz_service.attempt_state(db, e)
    if state.passed:
        # A learner who has passed can no longer take the quiz, but may look through its questions with the answers.
        return _quiz_preview(db, e, course, questions)
    served = quiz_service.served_questions(questions, course, e.id, state.next_no)
    return QuizOut(
        enrollment_id=e.id, pass_score=quiz_service.pass_score(course),
        questions=[
            QuizQuestionOut(
                id=q.id, type=q.type, text=q.text, options=list(q.options or []), marks=max(1, q.marks or 1),
                multiple=quiz_service.is_multiple(q),
            )
            for q in served
        ],
    )


def _quiz_preview(db, e, course, pool: list) -> QuizOut:
    """Read-only questions with the correct options and explanations, for a learner who has already passed. It shows the
    questions of the passing submission (falling back to the whole pool when that record is gone), so it is what they saw."""
    passing = quiz_repo.passing_final_attempt(db, e.id)
    shown = quiz_repo.questions_by_ids(db, course.id, [int(i) for i in (passing.question_ids or [])]) if passing else []
    return QuizOut(
        enrollment_id=e.id, pass_score=quiz_service.pass_score(course), passed=True,
        questions=[
            QuizQuestionOut(
                id=q.id, type=q.type, text=q.text, options=list(q.options or []), marks=max(1, q.marks or 1),
                multiple=quiz_service.is_multiple(q), correct_indices=quiz_service.correct_indices(q),
                explanation=q.explanation or None,
            )
            for q in (shown or pool)
        ],
    )


def submit_quiz(
    ctx: AuthContext, request: Request, background: BackgroundTasks, enrollment_id: int, body: QuizSubmitIn
) -> QuizResultOut:
    db = ctx.db
    e0, course = _own_open_enrollment(ctx, enrollment_id, check_open=True)
    e = own_enrollment(db, ctx.user, e0.id, lock=True)  # serialises concurrent submits -> unique attempt numbers
    questions = quiz_service.pool(db, course.id)
    if not questions:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This course has no assessment")
    state = quiz_service.attempt_state(db, e)
    if state.passed:
        raise HTTPException(status.HTTP_409_CONFLICT, "The assessment has already been passed")
    served = quiz_service.served_questions(questions, course, e.id, state.next_no)
    served_ids = {str(q.id) for q in served}
    stray = set(body.answers) - served_ids
    if stray:
        raise HTTPException(422, "Answers were given for questions that are not part of this attempt")
    for q in served:
        a = body.answers.get(str(q.id))
        indices = [] if a is None else (a if isinstance(a, list) else [a])
        if any(i < 0 or i >= len(q.options or []) for i in indices):
            raise HTTPException(422, f"Invalid option for question {q.id}")
    total, scored, pct = quiz_service.grade(served, body.answers)
    passed = float(pct) >= quiz_service.pass_score(course)
    try:
        repo.add_quiz_attempt(
            db,
            QuizAttempt(
                enrollment_id=e.id, module_id=None, attempt_no=state.next_no, score_pct=pct,
                total_marks=total, scored_marks=scored, passed=passed, question_ids=[q.id for q in served],
                answers=body.answers, created_by=ctx.user_id, modified_by=ctx.user_id,
            ),
        )
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Attempt conflict, please retry")
    notification_events.assignment_submitted(
        db, background, user=ctx.user, enrollment=e, course=course, score_pct=pct,
        pass_score=quiz_service.pass_score(course), passed=passed, attempt_no=state.next_no,
    )
    # a pass can complete the course (and issue the certificate); any attempt marks the enrolment as started
    result = evaluate_and_notify(db, ctx.user, e, course, background)
    cert_id = result.certificate.id if passed and result.certificate else None
    audit.record(
        db, request, action="quiz_submitted", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="enrollment", entity_id=e.id, outcome=AuditOutcome.SUCCESS, details={"attempt": state.next_no, "passed": passed},
    )
    db.commit()
    return QuizResultOut(
        score_pct=float(pct), scored_marks=scored, total_marks=total, pass_score=quiz_service.pass_score(course), passed=passed,
        certificate_id=cert_id,
    )


# ------------------------------------------------------------------------------------------ certificates
def _readable_certificate(ctx: AuthContext, certificate_id: int) -> LmsCertificate:
    cert = repo.active_certificate(ctx.db, certificate_id)
    owner = cert is not None and cert.user_id == ctx.user_id
    reporter = ctx.has("report.completion.view") or ctx.has("report.employee_history.view")
    if reporter and cert is not None and not owner and ctx.team_of is not None:
        holder = find_user(ctx.db, cert.user_id)
        reporter = holder is not None and holder.manager_user_id == ctx.team_of  # a direct report only
    if cert is None or not (owner or reporter):
        # a missing certificate and a colleague's certificate without a report privilege look the same
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Certificate not found")
    if owner and not (ctx.has("certificate.view_own") or ctx.has("report.completion.view")):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission to perform this action")
    return cert


def certificate_detail(ctx: AuthContext, certificate_id: int) -> CertificateDetailOut:
    return detail_out(ctx.db, _readable_certificate(ctx, certificate_id))


# ------------------------------------------------------------------------------------------------ feedback
def submit_feedback(ctx: AuthContext, request: Request, enrollment_id: int, body: FeedbackIn) -> FeedbackCreatedOut:
    db = ctx.db
    e, _course = _own_open_enrollment(ctx, enrollment_id, check_open=False)
    if e.status != EnrollmentStatus.COMPLETED:
        raise HTTPException(status.HTTP_409_CONFLICT, "Feedback can be submitted only after the course is completed")
    expected = {f"q{i}" for i in range(1, 11)}
    if set(body.ratings) != expected or any(not (1 <= v <= 5) for v in body.ratings.values()):
        raise HTTPException(422, "ratings must contain q1..q10, each between 1 and 5")
    if isinstance(body.overall_rating, int):
        overall = _RATING_TO_ENUM.get(body.overall_rating)
        if overall is None:
            raise HTTPException(422, "overallRating must be between 1 and 5")
    else:
        overall = body.overall_rating
    if repo.feedback_exists(db, e.id):
        raise HTTPException(status.HTTP_409_CONFLICT, "Feedback has already been submitted")
    fb = CourseFeedback(
        enrollment_id=e.id, user_id=e.user_id, course_id=e.course_id, ratings=body.ratings,
        overall_rating=overall, improvement_text=(body.improvement_text or "").strip() or None,
        created_by=ctx.user_id, modified_by=ctx.user_id,
    )
    try:
        repo.add_feedback(db, fb)
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Feedback has already been submitted")
    audit.record(
        db, request, action="feedback_submitted", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="enrollment", entity_id=e.id,
    )
    db.commit()
    return FeedbackCreatedOut(id=fb.id)
