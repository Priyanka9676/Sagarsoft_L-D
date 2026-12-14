"""Who may manage whose account (services/account_rank.py): user.manage and role.manage are not a way up."""
from __future__ import annotations

import pytest

from app import models as m
from app.repositories import roles as role_repo, users as user_repo
from app.services import roles as role_service, users as user_service

from .conftest import World as W

SUPER, ADMIN, HR, EMPLOYEE = 21, 22, 23, 24  # role ids seeded below
SUE, ADA, EVE = 3001, 3002, 3003
PRIVILEGES = ("user.manage", "role.manage")


@pytest.fixture()
def people(db, world, monkeypatch):
    monkeypatch.setattr(user_repo, "lock_users", lambda *a, **k: None)  # SQLite has no advisory locks
    monkeypatch.setattr(user_service.repo, "lock_users", lambda *a, **k: None)
    monkeypatch.setattr(role_repo, "lock_roles", lambda *a, **k: None)
    monkeypatch.setattr(role_service.repo, "lock_roles", lambda *a, **k: None)
    db.add_all([m.Role(id=SUPER, code="super_admin", name="Super Admin"), m.Role(id=ADMIN, code="admin", name="Admin"),
                m.Role(id=HR, code="hr", name="HR"), m.Role(id=EMPLOYEE, code="employee", name="Employee")])
    for uid, code, role in ((SUE, "SUE", SUPER), (ADA, "ADA", ADMIN), (EVE, "EVE", EMPLOYEE)):
        db.add(m.LmsUser(id=uid, name=code.title(), employee_code=code, password_hash="x", role_id=role))
    for pid, code in ((1, "user.manage"), (2, "role.manage"), (3, "policy.approve")):
        db.add(m.Privilege(id=pid, code=code, name=code, module="x"))
    db.commit()


@pytest.mark.parametrize("role,target", [("hr", SUE), ("hr", ADA), ("admin", SUE)])
def test_a_higher_account_cannot_be_reset_or_edited(admin_client, people, role, target):
    client = admin_client(*PRIVILEGES, role=role)
    assert client.post(f"/lms/users/{target}/reset-password").status_code == 403
    assert client.patch(f"/lms/users/{target}", json={"isActive": False}).status_code == 403


@pytest.mark.parametrize("role,wanted", [("hr", "super_admin"), ("hr", "admin"), ("admin", "super_admin")])
def test_a_higher_role_cannot_be_given(admin_client, people, role, wanted):
    client = admin_client(*PRIVILEGES, role=role)
    assert client.patch(f"/lms/users/{EVE}", json={"roleCode": wanted}).status_code == 403
    new = {"name": "New Person", "employeeCode": "NEW-1", "roleCode": wanted}
    assert client.post("/lms/users", json=new).status_code == 403


def test_the_same_or_a_lower_account_can_be_managed(admin_client, people):
    client = admin_client(*PRIVILEGES, role="admin")
    assert client.post(f"/lms/users/{EVE}/reset-password").status_code == 200
    assert client.patch(f"/lms/users/{ADA}", json={"department": "People"}).status_code == 200
    assert admin_client(*PRIVILEGES, role="super_admin").post(f"/lms/users/{SUE}/reset-password").status_code == 200


def test_the_last_super_admin_stays(admin_client, people):
    client = admin_client(*PRIVILEGES, role="super_admin")
    assert client.patch(f"/lms/users/{SUE}", json={"isActive": False}).status_code == 409
    assert client.patch(f"/lms/users/{SUE}", json={"roleCode": "admin"}).status_code == 409


def test_a_permission_the_editor_lacks_cannot_be_granted(admin_client, people):
    client = admin_client(*PRIVILEGES, role="hr")
    assert client.put(f"/lms/roles/{HR}/privileges", json={"privileges": ["policy.approve"]}).status_code == 403
    assert client.put(f"/lms/roles/{EMPLOYEE}/privileges", json={"privileges": ["user.manage"]}).status_code == 200
    assert client.put(f"/lms/roles/{SUPER}/privileges", json={"privileges": list(PRIVILEGES)}).status_code == 403
