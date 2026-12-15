"""Departments are picked from the departments table: the list, and what creating or editing a user accepts."""
from __future__ import annotations

import pytest

from app import models as m
from app.repositories import users as user_repo


@pytest.fixture()
def client(admin_client, world, db, monkeypatch):
    monkeypatch.setattr(user_repo, "lock_users", lambda *a, **k: None)  # SQLite has no advisory locks
    db.add(m.Role(id=2, code="admin", name="Admin"))
    db.add(m.Role(id=3, code="employee", name="Employee"))
    db.commit()
    return admin_client("user.manage")


def _create(client, **fields):
    return client.post("/lms/users", json={"name": "Some One", "employeeCode": "D1", "roleCode": "employee", **fields})


def test_the_list_leaves_out_a_switched_off_department(client, db):
    db.query(m.Department).filter_by(name="RPO").one().is_active = False
    db.commit()
    names = client.get("/lms/departments").json()
    assert names[:3] == ["IT", "Finance & Accounts", "Admin & Facilities"] and "RPO" not in names


def test_a_new_user_gets_a_listed_department_only(client):
    assert _create(client, department="Catering").status_code == 422
    made = _create(client, department=" admin & facilities ")
    assert made.status_code == 201 and made.json()["department"] == "Admin & Facilities"


def test_a_department_no_longer_listed_is_kept_until_it_is_changed(client, db, world):
    user = db.get(m.LmsUser, world.learner_b)
    user.employee_code, user.department, user.role_id = "B1", "Old Team", 3
    db.commit()
    url = f"/lms/users/{user.id}"
    assert client.patch(url, json={"department": "Old Team", "designation": "Lead"}).status_code == 200
    assert client.patch(url, json={"department": "Catering"}).status_code == 422
    assert client.patch(url, json={"department": "pmo"}).json()["department"] == "PMO"
    assert client.patch(url, json={"department": None}).json()["department"] is None


def test_the_filters_offer_every_department_even_with_nobody_in_it(client):
    listed = client.get("/lms/departments").json()
    response = client.get("/lms/users/filter-options")
    assert response.status_code == 200, (response.status_code, response.text)
    assert response.json()["departments"] == listed
