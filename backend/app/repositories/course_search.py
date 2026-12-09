"""Course catalog search: the published courses of a tenant, filtered, sorted and paged in SQL.

Published and accessible: the course is assigned to the tenant (kan.tenant_courses, which also holds the courses the
tenant created), Active, and approved. Keywords, bands and grades are JSON lists of strings; they are searched in
their JSON text, a value matched with its quotes so a filter for band "B1" does not also match "B10". Every query
here runs on PostgreSQL and on the tests' SQLite.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field

from sqlalchemy import Text, and_, case, cast, distinct, func, or_, select
from sqlalchemy.orm import Session, lazyload

from ..models import Course, CourseModule, TenantCourse, CourseFeedback, Enrollment
from ..core.enums import OverallRating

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


def _published(tenant_id: int):
    return (
        select(Course)
        .join(TenantCourse, and_(TenantCourse.course_id == Course.id, TenantCourse.tenant_id == tenant_id))
        .where(Course.status == "Active", Course.approval_status == "approved")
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


def search(
    db: Session, tenant_id: int, user_id: int, s: CourseSearch, *, limit: int, offset: int
) -> tuple[list[CourseHit], int]:
    """One page of the matching courses, and how many match in all."""
    base = _filtered(_published(tenant_id), s)
    total = db.scalar(select(func.count()).select_from(base.with_only_columns(Course.id).subquery())) or 0

    score = case(*((CourseFeedback.overall_rating == r, n) for r, n in RATING_SCORES.items()), else_=None)
    ratings = (
        select(CourseFeedback.course_id.label("course_id"), func.avg(score).label("rating"), func.count(CourseFeedback.id).label("n"))
        .where(CourseFeedback.tenant_id == tenant_id, CourseFeedback.is_active.is_(True))
        .group_by(CourseFeedback.course_id)
        .subquery()
    )
    learners = (
        select(Enrollment.course_id.label("course_id"), func.count(distinct(Enrollment.user_id)).label("n"))
        .where(Enrollment.tenant_id == tenant_id, Enrollment.is_active.is_(True))
        .group_by(Enrollment.course_id)
        .subquery()
    )
    mine = (
        select(Enrollment.course_id.label("course_id"), func.max(Enrollment.id).label("enrollment_id"))
        .where(Enrollment.tenant_id == tenant_id, Enrollment.user_id == user_id, Enrollment.is_active.is_(True))
        .group_by(Enrollment.course_id)
        .subquery()
    )
    module_count = (
        select(func.count(CourseModule.id))
        .where(CourseModule.course_id == Course.id, CourseModule.status == "Active")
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
    hits = [
        CourseHit(
            course=c, module_count=int(mc or 0), rating=float(avg) if avg is not None else None, rating_count=int(n or 0),
            learner_count=int(lc or 0), my_enrollment_id=int(eid) if eid is not None else None,
        )
        for c, mc, avg, n, lc, eid in rows
    ]
    return hits, int(total)


def facet_rows(db: Session, tenant_id: int) -> list[tuple]:
    """(category, level, delivery mode, language, bands, grades, keywords, duration hours) of every published course
    of the tenant: what the filter choices are built from."""
    stmt = _published(tenant_id).with_only_columns(
        Course.category, Course.level, Course.delivery_mode, Course.language, Course.bands, Course.grades,
        Course.keywords, Course.duration_hours,
    )
    return [tuple(r) for r in db.execute(stmt).all()]


def tenant_course_tags(db: Session, tenant_id: int) -> list[tuple]:
    """(language, bands, grades, keywords) of every course of the tenant, any status: the course form's suggestions."""
    stmt = (
        select(Course.language, Course.bands, Course.grades, Course.keywords)
        .join(TenantCourse, and_(TenantCourse.course_id == Course.id, TenantCourse.tenant_id == tenant_id))
    )
    return [tuple(r) for r in db.execute(stmt).all()]
