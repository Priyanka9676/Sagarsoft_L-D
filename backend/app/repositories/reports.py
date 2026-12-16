"""Report queries.

Definitions (as in the Flask LMS): participant = active user with at least one completed enrolment; the date range
filters `enrollments.created_at`. Feedback is read per course. Shaping the rows into report dictionaries and the
rate / average maths live in services/reports.py.
"""
from __future__ import annotations

from datetime import date

from sqlalchemy import and_, case, distinct, func, select
from sqlalchemy.orm import Session

from ..models import (
    Course, QuizQuestion, Batch, CourseFeedback, Enrollment, LmsCertificate, LmsUser, QuizAttempt,
)
from ..core.utils import escape_like
from ..core.enums import EnrollmentStatus, Gender
from ..schemas.common import DateRange
from .scope import in_team

UNASSIGNED = "Unassigned"
UNCATEGORISED = "Uncategorised"


def _like(text: str) -> str:
    return "%" + escape_like(text.strip()) + "%"


def _label(column, fallback: str):
    """Trimmed text, blank / NULL -> fallback (the report's "Unassigned" / "Uncategorised" bucket)."""
    return func.coalesce(func.nullif(func.trim(column), ""), fallback)


def _location_expr():
    return _label(LmsUser.location, UNASSIGNED)


def _category_expr():
    return _label(Course.category, UNCATEGORISED)


def _department_expr():
    return _label(LmsUser.department, UNASSIGNED)


# Dimensions of the training-participation drill-down (the "Actions" column of the group / category reports).
DIMENSIONS = {"category": _category_expr, "department": _department_expr, "location": _location_expr}


# ------------------------------------------------------------------------------------------- completion
def _completion_from(columns):
    return (
        select(*columns)
        .select_from(Enrollment)
        .join(LmsUser, LmsUser.id == Enrollment.user_id)
        .join(Course, Course.id == Enrollment.course_id)
        .outerjoin(
            Batch,
            (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id),
        )
        .outerjoin(LmsCertificate, (LmsCertificate.enrollment_id == Enrollment.id) & (LmsCertificate.is_active.is_(True)))
        .where(Enrollment.is_active.is_(True))
    )


def _completion_filters(stmt, rng: DateRange, *, q, course_ids, batch_ids, departments, designations, status, team=None):
    """The lists match any of their values, empty = not filtered. `designations`: the job titles (lower case) of the
    chosen org / band / grade; None = not filtered by them, empty = nobody sits there."""
    stmt = rng.apply(stmt, Enrollment.created_at).where(*in_team(Enrollment.user_id, team))
    if q:
        like = _like(q)
        stmt = stmt.where(
            LmsUser.name.ilike(like, escape="\\") | LmsUser.employee_code.ilike(like, escape="\\")
            | LmsCertificate.number.ilike(like, escape="\\")
        )
    if course_ids:
        stmt = stmt.where(Enrollment.course_id.in_(course_ids))
    if batch_ids:
        stmt = stmt.where(Enrollment.batch_id.in_(batch_ids))
    if departments:
        stmt = stmt.where(LmsUser.department.in_(departments))
    if designations is not None:
        stmt = stmt.where(func.lower(func.trim(LmsUser.designation)).in_(designations))
    if status is not None:
        stmt = stmt.where(Enrollment.status == status)
    return stmt


def final_assessment_columns():
    """(shown score, attempt count) of the enrolment in the surrounding query, as correlated subqueries. The shown score is
    that of the passing final-assessment attempt, else the latest attempt; module knowledge checks are left out. The
    query must also outer-join the enrolment's active certificate (its score is the fallback the callers coalesce to)."""
    final = (QuizAttempt.enrollment_id == Enrollment.id, QuizAttempt.module_id.is_(None), QuizAttempt.is_active.is_(True))
    shown = (
        select(QuizAttempt.score_pct).where(*final)
        .order_by(QuizAttempt.passed.desc(), QuizAttempt.submitted_at.desc()).limit(1).correlate(Enrollment).scalar_subquery()
    )
    attempts = select(func.count(QuizAttempt.id)).where(*final).correlate(Enrollment).scalar_subquery()
    return shown, attempts


def completion_rows(db: Session, rng: DateRange, *, offset: int | None, limit: int | None, **filters):
    """One row per enrolment, newest first. `quiz_score` is the score of the passing final-assessment attempt (else the
    latest attempt, else the certificate's score); `attempt_count` counts the final-assessment attempts."""
    shown, attempts = final_assessment_columns()
    cols = [
        Enrollment.id.label("enrollment_id"), LmsUser.name.label("employee_name"), LmsUser.email, LmsUser.employee_code,
        LmsUser.department, LmsUser.designation, Course.name.label("course_name"), Course.category,
        Batch.name.label("batch_name"), Enrollment.status, Enrollment.progress_pct,
        func.coalesce(shown, LmsCertificate.score).label("quiz_score"), attempts.label("attempt_count"),
        Enrollment.created_at, Enrollment.completed_at, LmsCertificate.id.label("certificate_id"),
        LmsCertificate.number.label("certificate_number"),
    ]
    stmt = _completion_filters(_completion_from(cols), rng, **filters).order_by(Enrollment.id.desc())
    if offset is not None:
        stmt = stmt.offset(offset)
    if limit is not None:
        stmt = stmt.limit(limit)
    return db.execute(stmt).all()


def completion_counts(db: Session, rng: DateRange, today: date, **filters) -> dict[str, int]:
    """total / completed / in progress / enrolled / certificates issued / overdue over the WHOLE filter, not the page.
    Overdue = past the batch due date and not completed."""
    overdue = and_(Batch.due_date.is_not(None), Batch.due_date < today, Enrollment.status != EnrollmentStatus.COMPLETED)
    row = db.execute(
        _completion_filters(
            _completion_from(
                [
                    func.count(Enrollment.id),
                    func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.COMPLETED),
                    func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.IN_PROGRESS),
                    func.count(Enrollment.id).filter(Enrollment.status == EnrollmentStatus.ENROLLED),
                    func.count(LmsCertificate.id),
                    func.count(Enrollment.id).filter(overdue),
                ],
            ),
            rng, **filters,
        )
    ).one()
    keys = ("total", "completed", "in_progress", "enrolled", "certificates", "overdue")
    return dict(zip(keys, (int(v) for v in row)))


def completion_filter_options(db: Session, team: int | None = None) -> dict[str, list]:
    """The report's dropdowns: courses and batches (the page cascades course -> batch)."""
    courses = db.execute(
        select(Course.id, Course.name).order_by(Course.name)
    ).all()
    batches = db.execute(
        select(Batch.batch_id, Batch.name, Batch.course_id)
        .where(*in_team(Batch.user_id, team))
        .group_by(Batch.batch_id, Batch.name, Batch.course_id).order_by(Batch.name)
    ).all()
    return {"courses": courses, "batches": batches}


# ------------------------------------------------------------------------------------- group / category
def _participation_aggregates(db: Session, rng: DateRange, group_col, team: int | None):
    """Active learners only (as in the source report): sessions = distinct courses, enrolled_users = distinct
    learners enrolled, participants = distinct learners with a completed enrolment, hours = course duration summed
    over completed enrolments, male / female = gender split of the participants."""
    done = Enrollment.status == EnrollmentStatus.COMPLETED
    cols = [
        func.count(distinct(Enrollment.course_id)).label("sessions"),
        func.count(distinct(Enrollment.user_id)).label("enrolled_users"),
        func.count(distinct(case((done, Enrollment.user_id)))).label("participants"),
        func.coalesce(func.sum(case((done, Course.duration_hours), else_=0)), 0).label("hours"),
        func.count(distinct(case((and_(done, LmsUser.gender == Gender.MALE), Enrollment.user_id)))).label("male"),
        func.count(distinct(case((and_(done, LmsUser.gender == Gender.FEMALE), Enrollment.user_id)))).label("female"),
    ]
    base = (
        select(group_col.label("grp"), *cols)
        .select_from(Enrollment)
        .join(LmsUser, LmsUser.id == Enrollment.user_id)
        .join(Course, Course.id == Enrollment.course_id)
        .where(Enrollment.is_active.is_(True), LmsUser.is_active.is_(True), *in_team(LmsUser.id, team))
    )
    base = rng.apply(base, Enrollment.created_at)
    return db.execute(base.group_by(group_col)).all()


def employees_by_location(db: Session, team: int | None = None) -> dict[str, int]:
    """location (blank -> "Unassigned") -> number of active users."""
    loc = _location_expr()
    return dict(
        db.execute(
            select(loc, func.count(LmsUser.id))
            .where(LmsUser.is_active.is_(True), *in_team(LmsUser.id, team)).group_by(loc)
        ).all()
    )


def participation_by_location(db: Session, rng: DateRange, team: int | None = None):
    """Rows with grp (location), sessions, enrolled_users, participants, hours, male, female."""
    return _participation_aggregates(db, rng, _location_expr(), team)


def participation_by_category(db: Session, rng: DateRange, team: int | None = None):
    """Rows with grp (course category, blank -> "Uncategorised") and the same aggregates."""
    return _participation_aggregates(db, rng, _category_expr(), team)


# ------------------------------------------------------------------------------- participation drill-down
def _participation_scope(stmt, dim: str, key: str | None, view: str, rng: DateRange, team: int | None):
    done = Enrollment.status == EnrollmentStatus.COMPLETED
    stmt = stmt.where(
        Enrollment.is_active.is_(True), LmsUser.is_active.is_(True),
        done if view == "completed" else ~done, *in_team(LmsUser.id, team),
    )
    if key:
        stmt = stmt.where(DIMENSIONS[dim]() == key)
    return rng.apply(stmt, Enrollment.created_at)


def _participation_from(stmt):
    return (
        stmt.select_from(Enrollment)
        .join(LmsUser, LmsUser.id == Enrollment.user_id)
        .join(Course, Course.id == Enrollment.course_id)
    )


def participation_detail(
    db: Session, dim: str, key: str | None, view: str, rng: DateRange, *, offset: int, limit: int, team: int | None = None
) -> tuple[list, int]:
    """(rows, total) of the enrolments behind a group / category cell. Completed: latest first; pending: longest first."""
    cols = [
        Enrollment.id.label("enrollment_id"), LmsUser.employee_code, LmsUser.name.label("employee_name"), LmsUser.email,
        LmsUser.location, LmsUser.department, Course.name.label("course_name"), Course.category, Enrollment.status,
        Enrollment.progress_pct, Enrollment.created_at, Enrollment.completed_at,
    ]
    order = (
        [Enrollment.completed_at.desc(), LmsUser.name] if view == "completed" else [Enrollment.created_at.asc(), LmsUser.name]
    )
    rows = db.execute(
        _participation_scope(_participation_from(select(*cols)), dim, key, view, rng, team)
        .order_by(*order).offset(offset).limit(limit)
    ).all()
    total = db.scalar(
        _participation_scope(_participation_from(select(func.count(Enrollment.id))), dim, key, view, rng, team)
    )
    return rows, int(total or 0)


def participation_pending_employees(
    db: Session, dim: str, key: str | None, rng: DateRange, team: int | None = None
) -> int:
    """Distinct learners with a pending enrolment in the scope (the "Send Reminders (N)" count)."""
    stmt = _participation_scope(
        _participation_from(select(func.count(distinct(Enrollment.user_id)))), dim, key, "pending", rng, team
    )
    return int(db.scalar(stmt) or 0)


def participation_keys(db: Session, dim: str, team: int | None = None) -> list[str]:
    """Distinct values of the dimension among the active learners' enrolments (the key dropdown)."""
    expr = DIMENSIONS[dim]()
    stmt = _participation_from(select(expr)).where(
        Enrollment.is_active.is_(True), LmsUser.is_active.is_(True), *in_team(LmsUser.id, team)
    )
    return sorted(r[0] for r in db.execute(stmt.group_by(expr)))


def pending_in_scope(db: Session, dim: str, key: str | None, rng: DateRange, team: int | None = None):
    """Rows of (enrollment id, user id, user name, course name, due date, end date) of the pending enrolments of a
    drill-down scope - the recipients of that scope's training reminder."""
    cols = [Enrollment.id, LmsUser.id, LmsUser.name, Course.name, Batch.due_date, Batch.end_date]
    stmt = _participation_scope(_participation_from(select(*cols)), dim, key, "pending", rng, team).outerjoin(
        Batch,
        (Batch.batch_id == Enrollment.batch_id) & (Batch.user_id == Enrollment.user_id),
    )
    return db.execute(stmt.limit(5000)).all()


# ----------------------------------------------------------------------------------------------- feedback
def feedback_courses(db: Session, rng: DateRange, team: int | None = None):
    """(course id, course name, responses) of every course with at least one feedback response, by name."""
    stmt = (
        select(Course.id, Course.name, func.count(CourseFeedback.id))
        .join(Course, Course.id == CourseFeedback.course_id)
        .where(CourseFeedback.is_active.is_(True), *in_team(CourseFeedback.user_id, team))
        .group_by(Course.id, Course.name).order_by(Course.name)
    )
    return db.execute(rng.apply(stmt, CourseFeedback.submitted_at)).all()


def feedback_rows(db: Session, rng: DateRange, course_id: int, team: int | None = None):
    """(ratings, overall rating, improvement text, submitted_at, employee name, department, location) of one course,
    newest first."""
    stmt = (
        select(
            CourseFeedback.ratings, CourseFeedback.overall_rating, CourseFeedback.improvement_text, CourseFeedback.submitted_at,
            LmsUser.name, LmsUser.department, LmsUser.location,
        )
        .join(LmsUser, (LmsUser.id == CourseFeedback.user_id))
        .where(
            CourseFeedback.is_active.is_(True), CourseFeedback.course_id == course_id,
            *in_team(CourseFeedback.user_id, team),
        )
    )
    stmt = rng.apply(stmt, CourseFeedback.submitted_at)
    return db.execute(stmt.order_by(CourseFeedback.submitted_at.desc())).all()


def completed_enrollment_count(db: Session, course_id: int, team: int | None = None) -> int:
    return db.scalar(
        select(func.count(Enrollment.id)).where(
            Enrollment.is_active.is_(True), Enrollment.status == EnrollmentStatus.COMPLETED,
            Enrollment.course_id == course_id, *in_team(Enrollment.user_id, team),
        )
    ) or 0


# ------------------------------------------------------------------------------------------ score report
def score_report_header(db: Session, enrollment_id: int, team: int | None = None):
    """(learner name, learner email, course name, pass score) of an enrolment, or None."""
    return db.execute(
        select(LmsUser.name, LmsUser.email, Course.name, Course.pass_score)
        .select_from(Enrollment)
        .join(LmsUser, LmsUser.id == Enrollment.user_id)
        .join(Course, Course.id == Enrollment.course_id)
        .where(Enrollment.id == enrollment_id, Enrollment.is_active.is_(True), *in_team(Enrollment.user_id, team))
    ).first()


def final_attempts(db: Session, enrollment_id: int) -> list[QuizAttempt]:
    """The enrolment's active final-assessment attempts (module knowledge checks excluded), oldest first."""
    return list(
        db.scalars(
            select(QuizAttempt).where(
                QuizAttempt.enrollment_id == enrollment_id,
                QuizAttempt.module_id.is_(None), QuizAttempt.is_active.is_(True),
            ).order_by(QuizAttempt.attempt_no)
        )
    )


def questions_by_id(db: Session, question_ids: list[int]) -> dict[int, QuizQuestion]:
    if not question_ids:
        return {}
    return {q.id: q for q in db.scalars(select(QuizQuestion).where(QuizQuestion.id.in_(question_ids)))}
