"""Course catalog search (GET /lms/courses/search): only the published courses of the caller's organisation, found by
title, code, description, instructor, keywords, bands and grades, filtered, sorted and paged."""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest
from fastapi import HTTPException

from app import models as m
from app.core.constants import CATEGORY_TYPES
from app import models as lm
from app.core.enums import EnrollmentStatus, OverallRating
from app.services import authoring
from app.schemas.courses import CourseIn, CourseUpdate
from app.core.utils import utcnow

FIRE, EXCEL, HIDDEN, PENDING, OTHER_TENANT = 20, 21, 22, 23, 24
SEARCH = "/lms/courses/search"


@pytest.fixture()
def catalog(db, world):
    w = world

    def course(id_, name, **kw):
        kw.setdefault("status", "Active")
        kw.setdefault("approval_status", "approved")
        kw.setdefault("category", "Organization-wide")
        return m.Course(id=id_, code=f"K{id_}", name=name, lms_course_id=f"LMS-K{id_}", **kw)

    db.add_all([
        course(
            FIRE, "Fire Safety Basics", level="Foundation", description="Learn how to evacuate a building safely.",
            instructor_name="Priya Sharma", keywords=["fire", "evacuation"], bands=["B1", "B2"], grades=["G3"],
            delivery_mode="Self-paced", language="English", duration_hours=1.5, published_at=datetime(2026, 11, 1),
        ),
        course(
            EXCEL, "Advanced Excel for Finance", category="Function-based", level="Advanced", instructor_name="Ravi Kumar",
            keywords=["spreadsheets", "pivot tables"], bands=["B10"], grades=["G5", "G6"], delivery_mode="Instructor-led",
            language="Hindi", duration_hours=8, enrollment_open=False, published_at=datetime(2026, 11, 20),
        ),
        course(HIDDEN, "Hidden Inactive", status="Inactive", bands=["B99"], language="Tamil"),
        course(PENDING, "Pending Approval", approval_status="pending"),
        course(OTHER_TENANT, "Beta Only"),
    ])
    db.add_all([
        m.TenantCourse(tenant_id=w.acme, course_id=c, source="assigned") for c in (FIRE, EXCEL, HIDDEN, PENDING)
    ] + [m.TenantCourse(tenant_id=w.beta, course_id=OTHER_TENANT, source="assigned")])
    enrollments = [  # (id, user, course): EXCEL has two learners, FIRE one
        (6000, w.learner_a, EXCEL), (6001, w.learner_b, EXCEL), (6002, w.learner_b, FIRE),
    ]
    for id_, user, course_id in enrollments:
        db.add(lm.Enrollment(id=id_, tenant_id=w.acme, user_id=user, course_id=course_id, status=EnrollmentStatus.COMPLETED,
                             progress_pct=100))
    for id_, (enr, user, course_id, rating) in enumerate([
        (6000, w.learner_a, EXCEL, OverallRating.EXCELLENT), (6001, w.learner_b, EXCEL, OverallRating.EXCELLENT),
        (6002, w.learner_b, FIRE, OverallRating.POOR),
    ], start=1):
        db.add(lm.CourseFeedback(id=id_, tenant_id=w.acme, enrollment_id=enr, user_id=user, course_id=course_id, ratings={},
                                 overall_rating=rating))
    db.commit()
    return w


@pytest.fixture()
def find(admin_client, catalog):
    """`find(**params)` -> the course ids of the first page, in order (as learner_a with learning.view only)."""
    client = admin_client("learning.view")

    def run(**params):
        r = client.get(SEARCH, params=params)
        assert r.status_code == 200, r.text
        return [c["id"] for c in r.json()["items"]]

    return run


def test_only_the_published_courses_of_the_organisation_are_listed_by_title(admin_client, catalog):
    body = admin_client("learning.view").get(SEARCH).json()
    # not the Inactive one, not the one awaiting approval, not another organisation's, not unassigned ones
    assert [c["id"] for c in body["items"]] == [EXCEL, catalog.live, catalog.tenant_made, FIRE]
    assert (body["total"], body["page"], body["pageSize"]) == (4, 1, 15)


@pytest.mark.parametrize("q, expected", [
    ("priya", [FIRE]),  # instructor name
    ("k21", [EXCEL]),  # course code
    ("EVACUATE", [FIRE]),  # description, any case
    ("pivot", [EXCEL]),  # keyword
    ("g6", [EXCEL]),  # grade
    ("b1", [EXCEL, FIRE]),  # band: the text search finds part of a value (B10 too)
    ("fire priya", [FIRE]),  # every word must be found
    ("fire ravi", []),
    ("excel ,", [EXCEL]),  # a word without letters or digits is ignored
    ("100%", []),  # % is a plain character, not a wildcard
])
def test_the_search_text_looks_in_every_searchable_field(find, q, expected):
    assert find(q=q) == expected


@pytest.mark.parametrize("params, expected", [
    ({"band": "B1"}, [FIRE]),  # a filter matches the whole band: B10 is not B1
    ({"band": "b10"}, [EXCEL]),
    ({"band": "B1,B10"}, [EXCEL, FIRE]),  # any of the values
    ({"grade": "G3"}, [FIRE]),
    ({"category": "Function-based"}, [EXCEL]),
    ({"level": "Foundation,Advanced"}, [EXCEL, FIRE]),
    ({"deliveryMode": "Instructor-led"}, [EXCEL]),
    ({"language": "hindi"}, [EXCEL]),
    ({"minHours": 2}, [EXCEL]),  # courses without a duration are left out
    ({"maxHours": 2}, [FIRE]),
    ({"minHours": 1, "maxHours": 8}, [EXCEL, FIRE]),
    ({"availability": "closed"}, [EXCEL]),
    ({"category": "Organization-wide", "availability": "open", "band": "B2"}, [FIRE]),  # every filter must match
    ({"q": "excel", "availability": "open"}, []),
])
def test_filters(find, params, expected):
    assert find(**params) == expected


def test_sorting(find, catalog):
    live, made = catalog.live, catalog.tenant_made
    assert find(sort="title", order="desc") == [FIRE, made, live, EXCEL]
    # newest first; courses with no publication date last
    assert find(sort="published") == [EXCEL, FIRE, made, live]
    assert find(sort="published", order="asc") == [FIRE, EXCEL, live, made]
    # best rated first (5.0, then 2.0); unrated last, by title
    assert find(sort="rating") == [EXCEL, FIRE, live, made]
    # most learners first (EXCEL and live have 2 each: by title); the soft-deleted enrolment of `made` does not count
    assert find(sort="popularity") == [EXCEL, live, FIRE, made]


def test_a_result_carries_its_catalog_details_rating_popularity_and_my_enrolment(admin_client, catalog):
    items = {c["id"]: c for c in admin_client("learning.view").get(SEARCH).json()["items"]}
    excel = items[EXCEL]
    assert excel["instructorName"] == "Ravi Kumar"
    assert (excel["keywords"], excel["bands"], excel["grades"]) == (["spreadsheets", "pivot tables"], ["B10"], ["G5", "G6"])
    assert (excel["deliveryMode"], excel["language"], excel["enrollmentOpen"]) == ("Instructor-led", "Hindi", False)
    assert excel["publishedAt"] == "2026-11-20T00:00:00Z"
    assert (excel["rating"], excel["ratingCount"], excel["learnerCount"]) == (5.0, 2, 2)
    assert excel["myEnrollmentId"] == 6000  # learner_a is enrolled
    assert items[FIRE]["myEnrollmentId"] is None  # only learner_b is
    assert (items[FIRE]["rating"], items[catalog.live]["rating"]) == (2.0, None)


def test_paging(admin_client, catalog):
    client = admin_client("learning.view")
    second = client.get(SEARCH, params={"page": 2, "pageSize": 5}).json()
    assert (second["items"], second["total"]) == ([], 4)
    assert client.get(SEARCH, params={"pageSize": 7}).status_code == 422


@pytest.mark.parametrize("params", [
    {"minHours": 5, "maxHours": 1}, {"sort": "price"}, {"order": "up"}, {"availability": "maybe"}, {"minHours": -1},
])
def test_bad_parameters_are_refused(admin_client, catalog, params):
    assert admin_client("learning.view").get(SEARCH, params=params).status_code == 422


def test_needs_learning_or_content_privilege(admin_client, catalog):
    assert admin_client("content.view").get(SEARCH).status_code == 200
    assert admin_client("dashboard.view").get(SEARCH).status_code == 403
    assert admin_client("dashboard.view").get(f"{SEARCH}/options").status_code == 403


def test_filter_options_come_from_the_published_courses(admin_client, catalog):
    body = admin_client("learning.view").get(f"{SEARCH}/options").json()
    assert body["categories"] == CATEGORY_TYPES
    assert body["levels"] == ["Foundation", "Intermediate", "Advanced"]
    assert body["deliveryModes"] == ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"]
    # the Inactive course's Tamil and B99 are not offered; bands in natural order
    assert (body["languages"], body["bands"], body["grades"]) == (["English", "Hindi"], ["B1", "B2", "B10"], ["G3", "G5", "G6"])
    assert body["maxDurationHours"] == 8


# ------------------------------------------------------------------------------------------- authoring the details
def test_a_new_course_is_saved_with_its_catalog_details_and_publication_date(learner, world):
    ctx = learner(world.learner_a)
    course = authoring.create_course(ctx, None, CourseIn(
        name="Data Privacy", category="Organization-wide", instructor_name="  Anu   Rao ", keywords=["GDPR", "gdpr", " "],
        bands=["B3"], grades=["G1", "G2"], delivery_mode="Blended", language="English", enrollment_open=False,
    ))
    assert course.instructor_name == "Anu Rao"
    assert course.keywords == ["GDPR"]  # blanks and repeats (ignoring case) dropped
    assert (course.bands, course.grades, course.delivery_mode, course.enrollment_open) == (["B3"], ["G1", "G2"], "Blended", False)
    assert course.published_at is not None and abs(course.published_at - utcnow()) < timedelta(minutes=1)


def test_an_update_can_clear_the_details(learner, world):
    ctx = learner(world.learner_a)
    course = authoring.create_course(ctx, None, CourseIn(
        name="Data Privacy", category="Organization-wide", instructor_name="Anu", bands=["B3"], language="English",
    ))
    authoring.update_course(ctx, None, course.id, CourseUpdate(instructor_name=None, language="", bands=[], enrollment_open=False))
    assert (course.instructor_name, course.language, course.bands, course.enrollment_open) == (None, None, [], False)


@pytest.mark.parametrize("field, value", [
    ("bands", ["B1, B2"]),  # a comma would break the comma-separated filters
    ("grades", ["x" * 31]),
    ("keywords", [f"k{i}" for i in range(21)]),
    ("instructor_name", "<script>"),
    ("language", "-"),
    ("delivery_mode", "Carrier pigeon"),
])
def test_bad_details_are_refused(field, value):
    with pytest.raises(ValueError):
        CourseIn(name="Data Privacy", category="Organization-wide", **{field: value})


def test_no_batch_can_be_scheduled_for_a_course_closed_for_enrollment(admin_client, catalog):
    start = date.today() + timedelta(days=5)
    body = {"courseId": EXCEL, "name": "Batch A", "startDate": str(start), "endDate": str(start + timedelta(days=30)),
            "userIds": [catalog.learner_a]}
    r = admin_client("batch.manage").post("/lms/batches", json=body)
    assert r.status_code == 409
    assert "closed for enrollment" in r.json()["detail"]


def test_closing_enrollment_is_refused_on_a_course_that_is_not_the_organisations(learner, catalog):
    with pytest.raises(HTTPException) as err:
        authoring.update_course(learner(catalog.learner_a), None, catalog.live, CourseUpdate(enrollment_open=False))
    assert err.value.status_code == 404
