"""The employee code of a user created or edited through the API is saved exactly as typed: no tenant prefix is added."""
from __future__ import annotations

import json

import pytest
from cryptography.fernet import Fernet
from fastapi import HTTPException
from pydantic import ValidationError
from starlette.requests import Request

from app.core.config import get_settings
from app import models as lm
from app.schemas.admin import UserCreateIn, UserPatchIn
from app.services import users as service

from .conftest import World as W

EMPLOYEE, MINE, OTHER, COLLEAGUE = 10, 2001, 2002, 2003


def _request() -> Request:
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": ("127.0.0.1", 1), "query_string": b""})


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    st = get_settings()
    monkeypatch.setattr(st, "lms_pii_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(st, "lms_pii_hash_key", "h" * 32)
    monkeypatch.setattr(st, "bcrypt_rounds", 4)
    monkeypatch.setattr(service.repo, "lock_tenant_users", lambda *a, **k: None)  # SQLite has no advisory locks


@pytest.fixture()
def people(db, world):
    db.add(lm.Role(id=EMPLOYEE, code="employee", name="Employee"))
    db.add(lm.LmsUser(id=MINE, tenant_id=W.acme, name="Mine", password_hash="x", role_id=EMPLOYEE, employee_code="M1"))
    db.add(lm.LmsUser(id=OTHER, tenant_id=W.beta, name="Other", password_hash="x", role_id=EMPLOYEE, employee_code="B-7"))
    db.add(lm.LmsUser(id=COLLEAGUE, tenant_id=W.acme, name="Colleague", password_hash="x", role_id=EMPLOYEE, employee_code="M2"))
    db.commit()


def _create(learner, code):
    out = service.create_user(learner(W.learner_a), _request(), UserCreateIn(name="New Person", employee_code=code, role_code="employee"))
    return json.loads(out.body)


def _status(call):
    with pytest.raises(HTTPException) as e:
        call()
    return e.value.status_code


class TestCreate:
    @pytest.mark.parametrize("typed", ["1234", "EMP-007", "abc", "acme-1"])
    def test_the_code_is_saved_as_typed(self, people, learner, db, typed):
        out = _create(learner, typed)
        assert out["employeeCode"] == typed
        assert db.get(lm.LmsUser, out["id"]).employee_code == typed

    def test_a_code_taken_in_the_same_tenant_is_refused(self, people, learner):
        assert _status(lambda: _create(learner, "M1")) == 409

    def test_a_code_held_by_another_tenant_is_allowed(self, people, learner, db):
        out = _create(learner, "B-7")
        assert out["employeeCode"] == "B-7"
        assert db.get(lm.LmsUser, out["id"]).tenant_id == W.acme

    def test_the_schema_still_limits_the_characters(self):
        for bad in ("A B", "A_B", "A@B", "x" * 61):
            with pytest.raises(ValidationError):
                UserCreateIn(name="N", employee_code=bad, role_code="employee")


class TestEdit:
    def test_a_new_code_is_saved_as_typed(self, people, learner, db):
        out = service.patch_user(learner(W.learner_a), _request(), MINE, UserPatchIn(employee_code="NEW-9"))
        assert out["employee_code"] == "NEW-9"
        db.expire_all()
        assert db.get(lm.LmsUser, MINE).employee_code == "NEW-9"

    def test_a_code_in_use_in_the_tenant_is_refused(self, people, learner, db):
        assert _status(lambda: service.patch_user(learner(W.learner_a), _request(), MINE, UserPatchIn(employee_code="M2"))) == 409
        assert db.get(lm.LmsUser, MINE).employee_code == "M1"

    def test_a_code_held_by_another_tenant_is_allowed(self, people, learner, db):
        out = service.patch_user(learner(W.learner_a), _request(), MINE, UserPatchIn(employee_code="B-7"))
        assert out["employee_code"] == "B-7"

    def test_sending_the_current_code_changes_nothing(self, people, learner):
        out = service.patch_user(learner(W.learner_a), _request(), MINE, UserPatchIn(employee_code="M1", department="Ops"))
        assert out["employee_code"] == "M1" and out["department"] == "Ops"
