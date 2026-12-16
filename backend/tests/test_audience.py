"""Who a course is for: an employee's designation places them on the bands and grades chart; a course is ticked for
boxes of it. Everyone sees every course; the chart decides who can be put in a batch."""
from __future__ import annotations

from datetime import date, timedelta

import pytest

from app import models as m
from app.repositories import batches as batch_repo, users as user_repo


@pytest.fixture()
def chart(db, world):
    """Bands Doer / Lead, grades G1 / G2; Tech has Doer G1 and Lead G2, Support has Doer G1."""
    db.add_all([m.Band(id=1, name="Doer"), m.Band(id=2, name="Lead"), m.Grade(id=1, name="G1"), m.Grade(id=2, name="G2")])
    db.flush()
    db.add_all([
        m.JobTitle(name="Associate Engineer", org="Tech", band_id=1, grade_id=1),
        m.JobTitle(name="Lead Engineer", org="Tech", band_id=2, grade_id=2),
        m.JobTitle(name="Associate", org="Support", band_id=1, grade_id=1),
    ])
    db.add(m.Role(id=3, code="employee", name="Employee"))
    db.get(m.LmsUser, world.learner_a).designation = "Associate Engineer"
    db.get(m.LmsUser, world.learner_b).designation = "Associate"
    db.commit()


def _create(client, name, **fields):
    r = client.post("/lms/authoring/courses", json={"name": name, "category": "Technical", "level": "Foundation", "deliveryMode": "Self-paced", **fields})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_the_chosen_boxes_name_the_bands_and_grades(api, world, chart, db):
    client = api(world.admin_id)
    course = db.get(m.Course, _create(client, "Ticked", audienceCells=["2:2", "1:1", "1:1"]))
    assert (course.audience_org, course.audience_cells) == (None, ["1:1", "2:2"])
    assert (course.bands, course.grades) == (["Doer", "Lead"], ["G1", "G2"])
    nobody = client.post("/lms/authoring/courses", json={"name": "No one", "category": "Technical", "level": "Foundation", "deliveryMode": "Self-paced", "audienceCells": ["2:1"]})
    assert nobody.status_code == 422  # no title sits at Lead G1
    support = {"name": "No two", "category": "Technical", "audienceOrg": "Support", "audienceCells": ["2:2"]}
    assert client.post("/lms/authoring/courses", json=support).status_code == 422  # only Tech has Lead G2


def test_every_course_is_shown_to_every_employee(api, admin_client, world, chart):
    admin = api(world.admin_id)
    _create(admin, "Everyone")
    _create(admin, "Tech Doers", audienceOrg="Tech", audienceCells=["1:1"])
    _create(admin, "Leads", audienceCells=["2:2"])
    support_only = _create(admin, "Support Doers", audienceOrg="Support", audienceCells=["1:1"])

    def seen(user_id):
        client = admin_client("course_catalog.view", "learning.view", user_id=user_id)
        r = client.get("/lms/courses/search", params={"pageSize": 30})
        assert r.status_code == 200, r.text
        return [c for c in r.json()["items"] if not c["name"].startswith("Course C")]

    everything = ["Everyone", "Leads", "Support Doers", "Tech Doers"]
    assert [c["name"] for c in seen(world.learner_a)] == everything
    assert [c["name"] for c in seen(world.learner_b)] == everything
    client = admin_client("course_catalog.view", "learning.view", user_id=world.learner_a)
    assert client.get(f"/lms/courses/{support_only}").status_code == 200


def test_a_batch_takes_only_the_courses_employees(api, admin_client, world, chart, db, monkeypatch):
    monkeypatch.setattr(batch_repo, "lock_batch_creation", lambda *a, **k: None)  # SQLite has no advisory locks
    course = _create(api(world.admin_id), "Tech Doers", audienceOrg="Tech", audienceCells=["1:1"])
    client = admin_client("batch.manage")
    listed = client.get("/lms/users", params={"courseId": course}).json()
    assert [u["name"] for u in listed["items"]] == ["Ann"] and listed["eligibleCount"] == 1
    start = date.today() + timedelta(days=3)
    body = {"courseId": course, "name": "Batch A", "startDate": str(start), "endDate": str(start + timedelta(days=20))}
    refused = client.post("/lms/batches", json={**body, "userIds": [world.learner_b]})
    assert refused.status_code == 422 and "bands and grades" in refused.json()["detail"]
    ids, _ = user_repo.resolve_batch_candidates(
        db, course, date.today(), department=None, location=None, exclude_ids=[], designations=["associate engineer"]
    )
    assert ids == [world.learner_a]


def test_band_and_grade_narrow_who_a_batch_offers_and_takes(api, admin_client, world, chart, db, monkeypatch):
    monkeypatch.setattr(batch_repo, "lock_batch_creation", lambda *a, **k: None)  # SQLite has no advisory locks
    course = _create(api(world.admin_id), "Open To All")
    client = admin_client("batch.manage")
    options = client.get("/lms/users/filter-options").json()
    assert (options["bands"], options["grades"]) == (["Doer", "Lead"], ["G1", "G2"])

    def offered(**params):
        return [u["name"] for u in client.get("/lms/users", params={"courseId": course, **params}).json()["items"]]

    assert sorted(offered(band="Doer")) == ["Ann", "Bob"]
    assert offered(band="Doer", grade="G2") == []
    assert offered(org="Support") == ["Bob"]
    assert sorted(offered(band="Doer,Lead", grade="G1,G2")) == ["Ann", "Bob"]  # any of those picked
    assert offered(org="Tech", band="Doer", grade="G1") == ["Ann"]
    assert {"name": "Associate", "org": "Support", "band": "Doer", "grade": "G1"} in client.get("/lms/job-titles").json()
    start = date.today() + timedelta(days=3)
    body = {"courseId": course, "name": "Leads", "startDate": str(start), "endDate": str(start + timedelta(days=20))}
    assert client.post("/lms/batches", json={**body, "band": "Lead"}).status_code == 422  # nobody is a Lead
    made = client.post("/lms/batches", json={**body, "band": "Doer", "grade": "G1"})
    assert made.status_code == 201 and made.json()["addedCount"] == 2


def test_a_user_gets_a_designation_from_the_chart(admin_client, world, chart, monkeypatch):
    monkeypatch.setattr(user_repo, "lock_users", lambda *a, **k: None)
    client = admin_client("user.manage")
    body = {"name": "Some One", "employeeCode": "D1", "roleCode": "employee"}
    assert client.post("/lms/users", json={**body, "designation": "Wizard"}).status_code == 422
    made = client.post("/lms/users", json={**body, "designation": "lead engineer"})
    assert made.json()["designation"] == "Lead Engineer"
    listed = client.get("/lms/job-titles").json()
    assert {"name": "Lead Engineer", "org": "Tech", "band": "Lead", "grade": "G2"} in listed
