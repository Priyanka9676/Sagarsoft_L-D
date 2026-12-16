"""Course catalog search: the published courses, filtered, sorted and paged in SQL.

Published and accessible: the course is Active. Keywords, bands and grades are JSON lists of strings; they are searched in
their JSON text, a value matched with its quotes so a filter for band "B1" does not also match "B10". Every query
here runs on PostgreSQL and on the tests' SQLite.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

from sqlalchemy import Text, case, cast, distinct, func, or_, select
from sqlalchemy.orm import Session, lazyload

from ..models import Batch, Course, CourseModule, CourseFeedback, Enrollment, EnrollmentRequest
from ..core.enums import BatchStatus, EnrollmentStatus, OverallRating, RequestStatus

# An overall rating as a number, for the average: excellent 5 ... very poor 1.
RATING_SCORES = {
    OverallRating.EXCELLENT: 5, OverallRating.GOOD: 4, OverallRating.AVERAGE: 3, OverallRating.POOR: 2,
    OverallRating.VERY_POOR: 1,
}


@dataclass
class CourseSearch:
    """What to look for. Within one filter any of its values matches; different filters must all match."""
    terms: list[str] = field(default_factory=list)  # every term must be found in at least one searched field
    categories: list[str] = field(default_factory=list)
    levels: list[str] = field(default_factory=list)
    delivery_modes: list[str] = field(default_factory=list)
    languages: list[str] = field(default_factory=list)
    bands: list[str] = field(default_factory=list)
    grades: list[str] = field(default_factory=list)
    min_hours: float | None = None
    max_hours: float | None = None
    enrollment_open: bool | None = None  # True: open for enrollment, False: closed, None: either
    sort: str = "title"
    descending: bool = False


@dataclass
class CourseHit:
    course: Course
    module_count: int
    rating: float | None
    rating_count: int
    learner_count: int
    my_enrollment_id: int | None
    my_enrollment_status: EnrollmentStatus | None = None
    my_request: tuple[int, RequestStatus, str | None] | None = None  # (id, status, rejection reason)


def _published():
    """Every published course: everyone sees them all."""
    return select(Course).where(Course.is_active.is_(True))


def my_requests(db: Session, user_id: int, course_ids: list[int]) -> dict[int, tuple[int, RequestStatus, str | None]]:
    """The caller's latest request per course, cancelled ones left out."""
    stmt = (
        select(EnrollmentRequest.course_id, EnrollmentRequest.id, EnrollmentRequest.status, EnrollmentRequest.rejection_reason)
        .where(
            EnrollmentRequest.user_id == user_id, EnrollmentRequest.course_id.in_(course_ids),
            EnrollmentRequest.status != RequestStatus.CANCELLED,
        )
        .order_by(EnrollmentRequest.id)
    )
    return {course_id: (rid, st, reason) for course_id, rid, st, reason in db.execute(stmt).all()}


def admin_counts(db: Session, course_ids: list[int]) -> tuple[dict[int, int], dict[int, int], dict[int, int]]:
    """Per course: batches (rejected ones left out), learners who completed it, requests still open."""
    def grouped(column, counted, *where) -> dict[int, int]:
        stmt = select(column, counted).where(column.in_(course_ids), *where).group_by(column)
        return {k: int(n) for k, n in db.execute(stmt).all()}

    return (
        grouped(Batch.course_id, func.count(distinct(Batch.batch_id)), Batch.is_active.is_(True), Batch.status != BatchStatus.REJECTED),
        grouped(
            Enrollment.course_id, func.count(distinct(Enrollment.user_id)), Enrollment.is_active.is_(True),
            Enrollment.status == EnrollmentStatus.COMPLETED,
        ),
        grouped(
            EnrollmentRequest.course_id, func.count(EnrollmentRequest.id),
            EnrollmentRequest.status.in_((RequestStatus.WAITING_MANAGER, RequestStatus.WAITING_BATCH)),
        ),
    )


def _json_text(column):
    """A JSON list column as lower-case text: `["fire safety", "b1"]`."""
    return func.lower(cast(column, Text))


def _json_fragment(value: str, *, whole: bool) -> str:
    """`value` as it appears in the JSON text of a list (lower case): quoted when the whole value must match."""
    encoded = json.dumps(value.lower())
    return encoded if whole else encoded[1:-1]


def _term_matches(term: str):
    """The term in the title, code, description, instructor name, or a keyword, band or grade (ignoring case)."""
    plain = term.lower()
    fields = [func.lower(c).contains(plain, autoescape=True) for c in (Course.name, Course.code, Course.description, Course.instructor_name)]
    in_json = _json_fragment(term, whole=False)
    fields += [_json_text(c).contains(in_json, autoescape=True) for c in (Course.keywords, Course.bands, Course.grades)]
    return or_(*fields)


def _any_tag(column, values: list[str]):
    return or_(*(_json_text(column).contains(_json_fragment(v, whole=True), autoescape=True) for v in values))


def _filtered(stmt, s: CourseSearch):
    for term in s.terms:
        stmt = stmt.where(_term_matches(term))
    if s.categories:
        stmt = stmt.where(Course.category.in_(s.categories))
    if s.levels:
        stmt = stmt.where(Course.level.in_(s.levels))
    if s.delivery_modes:
        stmt = stmt.where(Course.delivery_mode.in_(s.delivery_modes))
    if s.languages:
        stmt = stmt.where(func.lower(Course.language).in_([v.lower() for v in s.languages]))
    if s.bands:
        stmt = stmt.where(_any_tag(Course.bands, s.bands))
    if s.grades:
        stmt = stmt.where(_any_tag(Course.grades, s.grades))
    if s.min_hours is not None:
        stmt = stmt.where(Course.duration_hours >= s.min_hours)
    if s.max_hours is not None:
        stmt = stmt.where(Course.duration_hours <= s.max_hours)
    if s.enrollment_open is not None:
        stmt = stmt.where(Course.enrollment_open.is_(s.enrollment_open))
    return stmt


def _last_if_null(column):
    return case((column.is_(None), 1), else_=0)


def search(db: Session, user_id: int, s: CourseSearch, *, limit: int, offset: int) -> tuple[list[CourseHit], int]:
    """One page of the matching courses, and how many match in all."""
    base = _filtered(_published(), s)
    total = db.scalar(select(func.count()).select_from(base.with_only_columns(Course.id).subquery())) or 0

    score = case(*((CourseFeedback.overall_rating == r, n) for r, n in RATING_SCORES.items()), else_=None)
    ratings = (
        select(CourseFeedback.course_id.label("course_id"), func.avg(score).label("rating"), func.count(CourseFeedback.id).label("n"))
        .where(CourseFeedback.is_active.is_(True))
        .group_by(CourseFeedback.course_id)
        .subquery()
    )
    learners = (
        select(Enrollment.course_id.label("course_id"), func.count(distinct(Enrollment.user_id)).label("n"))
        .where(Enrollment.is_active.is_(True))
        .group_by(Enrollment.course_id)
        .subquery()
    )
    mine = (
        select(Enrollment.course_id.label("course_id"), func.max(Enrollment.id).label("enrollment_id"))
        .where(Enrollment.user_id == user_id, Enrollment.is_active.is_(True))
        .group_by(Enrollment.course_id)
        .subquery()
    )
    module_count = (
        select(func.count(CourseModule.id))
        .where(CourseModule.course_id == Course.id, CourseModule.is_active.is_(True))
        .correlate(Course)
        .scalar_subquery()
    )
    learner_count = func.coalesce(learners.c.n, 0)
    stmt = (
        base.add_columns(module_count.label("module_count"), ratings.c.rating, ratings.c.n, learner_count, mine.c.enrollment_id)
        .outerjoin(ratings, ratings.c.course_id == Course.id)
        .outerjoin(learners, learners.c.course_id == Course.id)
        .outerjoin(mine, mine.c.course_id == Course.id)
        # the list needs none of the course's joined relationships (its SCORM package, certificate template)
        .options(lazyload(Course.scorm), lazyload(Course.template))
    )

    def direction(column):
        return column.desc() if s.descending else column.asc()

    title = func.lower(Course.name)
    if s.sort == "published":
        # courses without a publication date come last either way; among them the newer course (higher id) first
        order = [_last_if_null(Course.published_at), direction(Course.published_at), direction(Course.id)]
    elif s.sort == "rating":
        order = [_last_if_null(ratings.c.rating), direction(ratings.c.rating), func.coalesce(ratings.c.n, 0).desc(), title]
    elif s.sort == "popularity":
        order = [direction(learner_count), title]
    else:
        order = [direction(title), Course.id]
    rows = db.execute(stmt.order_by(*order, Course.id).limit(limit).offset(offset)).all()
    mine_ids = [r[5] for r in rows if r[5] is not None]
    statuses = dict(db.execute(select(Enrollment.id, Enrollment.status).where(Enrollment.id.in_(mine_ids))).all())
    requests = my_requests(db, user_id, [r[0].id for r in rows])
    hits = [
        CourseHit(
            course=c, module_count=int(mc or 0), rating=float(avg) if avg is not None else None, rating_count=int(n or 0),
            learner_count=int(lc or 0), my_enrollment_id=int(eid) if eid is not None else None,
            my_enrollment_status=statuses.get(eid), my_request=requests.get(c.id),
        )
        for c, mc, avg, n, lc, eid in rows
    ]
    return hits, int(total)


def facet_rows(db: Session) -> list[tuple]:
    """(category, level, delivery mode, language, bands, grades, keywords, duration hours) of every published course:
    what the filter choices are built from."""
    stmt = _published().with_only_columns(
        Course.category, Course.level, Course.delivery_mode, Course.language, Course.bands, Course.grades,
        Course.keywords, Course.duration_hours,
    )
    return [tuple(r) for r in db.execute(stmt).all()]


def course_tags(db: Session) -> list[tuple]:
    """(language, keywords) of every course, any status: the course form's suggestions."""
    stmt = select(Course.language, Course.keywords)
    return [tuple(r) for r in db.execute(stmt).all()]
