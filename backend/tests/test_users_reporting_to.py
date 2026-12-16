"""The optional "Reporting to" of a user: the dropdown list (GET /lms/users/reporting-to) and the rule that manager_user_id,
when given, is an active admin, HR or manager."""
from __future__ import annotations

import json
from datetime import date

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from starlette.requests import Request

from app.core.config import get_settings
from app import models as lm
from app.routers.users import router
from app.schemas.admin import UserCreateIn, UserPatchIn
from app.services import users as service

from .conftest import World as W

EMPLOYEE, ADMIN, HR, MANAGER = 10, 11, 12, 13  # lms.roles ids seeded below
AL, ADA, HAL, MIA, INA, EVE = 2001, 2002, 2003, 2004, 2005, 2006


def _request() -> Request:
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": ("127.0.0.1", 1), "query_string": b""})


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    st = get_settings()
    monkeypatch.setattr(st, "bcrypt_rounds", 4)
    monkeypatch.setattr(service.repo, "lock_users", lambda *a, **k: None)  # SQLite has no advisory locks


@pytest.fixture()
def people(db, world):
    db.add_all([
        lm.Role(id=EMPLOYEE, code="employee", name="Employee"), lm.Role(id=ADMIN, code="admin", name="Admin"),
        lm.Role(id=HR, code="hr", name="HR"), lm.Role(id=MANAGER, code="manager", name="Manager"),
    ])

    def user(id_, name, role, **kw):
        db.add(lm.LmsUser(id=id_, name=name, password_hash="x", role_id=role, employee_code=f"U{id_}", **kw))

    user(AL, "Al Admin", ADMIN)
    user(ADA, "Ada Admin", ADMIN)
    user(HAL, "hal hr", HR)  # lower-case on purpose: the list sorts by name ignoring case
    user(MIA, "Mia Manager", MANAGER)
    user(INA, "Ina Inactive", MANAGER, is_active=False)
    user(EVE, "Eve Employee", EMPLOYEE)
    db.commit()


def _create(learner, **kw):
    out = service.create_user(learner(W.learner_a), _request(), UserCreateIn(name="New Person", employee_code="N1", role_code="employee", **kw))
    return json.loads(out.body)


def _status(call):
    with pytest.raises(HTTPException) as e:
        call()
    return e.value.status_code


class TestReportingToOptions:
    def test_lists_the_active_admins_hr_and_managers_by_name(self, people, learner):
        out = service.reporting_to_options(learner(W.learner_a))
        assert [(o.name, o.role_code, o.role_name) for o in out] == [
            ("Ada Admin", "admin", "Admin"), ("Al Admin", "admin", "Admin"), ("hal hr", "hr", "HR"),
            ("Mia Manager", "manager", "Manager"),
        ]
        assert [o.id for o in out] == [ADA, AL, HAL, MIA]  # no employees, nobody inactive

    def test_the_response_is_camel_case(self, people, learner):
        out = service.reporting_to_options(learner(W.learner_a))
        assert out[0].model_dump(by_alias=True) == {"id": ADA, "name": "Ada Admin", "roleCode": "admin", "roleName": "Admin"}

    def test_the_route_is_declared_before_the_user_id_routes(self):
        paths = [r.path for r in router.routes]
        assert paths.index("/users/reporting-to") < paths.index("/users/{user_id}")


class TestReportingToOnCreate:
    def test_it_is_not_required(self, people, learner):
        assert _create(learner)["managerUserId"] is None

    @pytest.mark.parametrize("manager", [AL, HAL, MIA])
    def test_an_admin_hr_or_manager_is_saved_as_manager_user_id(self, people, learner, db, manager):
        out = _create(learner, manager_user_id=manager)
        assert out["managerUserId"] == manager
        assert db.get(lm.LmsUser, out["id"]).manager_user_id == manager

    def test_an_employee_cannot_be_reported_to(self, people, learner):
        assert _status(lambda: _create(learner, manager_user_id=EVE)) == 422

    def test_an_inactive_user_or_nobody_is_not_found(self, people, learner):
        for manager in (INA, 999999):
            assert _status(lambda: _create(learner, manager_user_id=manager)) == 404


class TestReportingToOnPatch:
    def test_it_can_be_set_changed_and_cleared(self, people, learner, db):
        ctx = learner(W.learner_a)
        for manager in (MIA, HAL, None):
            out = service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=manager))
            assert out["manager_user_id"] == manager

    def test_an_employee_cannot_be_the_manager(self, people, learner):
        assert _status(lambda: service.patch_user(learner(W.learner_a), _request(), EVE, UserPatchIn(manager_user_id=W.learner_b))) == 422

    def test_a_user_cannot_report_to_themselves(self, people, learner):
        assert _status(lambda: service.patch_user(learner(W.learner_a), _request(), MIA, UserPatchIn(manager_user_id=MIA))) == 404

    def test_sending_the_same_valid_manager_again_is_fine(self, people, learner):
        ctx = learner(W.learner_a)
        service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=MIA))
        out = service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=MIA, department="Finance"))
        assert out["manager_user_id"] == MIA and out["department"] == "Finance"

    def test_a_manager_who_is_no_longer_valid_is_refused_when_sent_again(self, people, learner, db):
        ctx = learner(W.learner_a)
        service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=MIA))
        db.get(lm.LmsUser, MIA).is_active = False
        db.commit()
        assert _status(lambda: service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=MIA))) == 404



class TestManagerNameInTheList:
    def _list(self, learner):
        from app.schemas.common import PageParams
        out = service.list_users(
            learner(W.learner_a), q=None, role_code=None, is_active=None, department=None, location=None,
            p=PageParams(page=1, page_size=30),
        )
        return {i["id"]: i for i in out["items"]}

    def test_each_user_shows_the_name_of_whoever_they_report_to(self, people, learner, db):
        ctx = learner(W.learner_a)
        service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=MIA))
        items = self._list(learner)
        assert items[EVE]["managerUserId"] == MIA and items[EVE]["managerName"] == "Mia Manager"
        assert items[MIA]["managerUserId"] is None and items[MIA]["managerName"] is None

    def test_an_inactive_manager_is_still_named(self, people, learner, db):
        service.patch_user(learner(W.learner_a), _request(), EVE, UserPatchIn(manager_user_id=MIA))
        db.get(lm.LmsUser, MIA).is_active = False
        db.commit()
        assert self._list(learner)[EVE]["managerName"] == "Mia Manager"

    def test_edit_and_create_carry_the_name_too(self, people, learner):
        ctx = learner(W.learner_a)
        assert service.patch_user(ctx, _request(), EVE, UserPatchIn(manager_user_id=HAL))["manager_name"] == "hal hr"
        assert _create(learner, manager_user_id=AL)["managerName"] == "Al Admin"


class TestEmployeeDetails:
    DETAILS = {"empType": "Contract", "dateOfJoining": "2024-03-05", "l2ManagerUserId": MIA, "client": " Acme Corp ",
               "totalExperience": 4.5}

    def test_they_are_saved_on_create_and_returned(self, people, learner, db):
        out = _create(learner, **self.DETAILS)
        assert (out["empType"], out["dateOfJoining"], out["l2ManagerUserId"], out["l2ManagerName"], out["client"],
                out["totalExperience"]) == ("Contract", "2024-03-05", MIA, "Mia Manager", "Acme Corp", 4.5)
        assert db.get(lm.LmsUser, out["id"]).date_of_joining == date(2024, 3, 5)

    def test_they_can_be_changed_and_cleared(self, people, learner):
        ctx = learner(W.learner_a)
        out = service.patch_user(ctx, _request(), EVE, UserPatchIn(**self.DETAILS))
        assert (out["client"], out["l2_manager_name"]) == ("Acme Corp", "Mia Manager")
        out = service.patch_user(ctx, _request(), EVE, UserPatchIn(**{name: None for name in self.DETAILS}))
        assert [out[k] for k in ("emp_type", "date_of_joining", "l2_manager_user_id", "client", "total_experience")] == [None] * 5

    def test_an_l2_manager_who_has_since_left_does_not_block_a_save(self, people, learner, db):
        db.get(lm.LmsUser, EVE).l2_manager_user_id = INA
        db.commit()
        out = service.patch_user(learner(W.learner_a), _request(), EVE, UserPatchIn(l2_manager_user_id=INA, client="Acme"))
        assert (out["client"], out["l2_manager_user_id"]) == ("Acme", INA)

    def test_an_employee_cannot_be_the_l2_manager(self, people, learner):
        assert _status(lambda: _create(learner, l2_manager_user_id=EVE)) == 422

    @pytest.mark.parametrize("bad", [
        {"emp_type": "Robot"}, {"total_experience": 61}, {"total_experience": -1}, {"date_of_joining": "1900-01-01"},
    ])
    def test_impossible_values_are_refused(self, bad):
        with pytest.raises(ValidationError):
            UserPatchIn(**bad)
