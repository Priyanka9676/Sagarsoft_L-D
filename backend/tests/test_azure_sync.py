"""Employee sync from the Azure directory (services/azure_sync.py). The directory is a list made here."""
import pytest

from app import models as lm
from app.repositories import users as user_repo
from app.services import azure

URL = "/lms/users/sync-azure"


def account(mail, **kw):
    return {"mail": mail, "userPrincipalName": mail, "displayName": kw.pop("name", "New Person"), "userType": "Member",
            "accountEnabled": True, **kw}


@pytest.fixture()
def setup(db, world, admin_client, monkeypatch):
    db.add_all([lm.Role(id=2, code="employee", name="Employee"), lm.Role(id=3, code="admin", name="Admin")])
    db.add(lm.LmsUser(id=1, name="Kept Name", email="kept@example.com", password_hash="x", role_id=2, location="Pune", is_active=True))
    db.add(lm.LmsUser(id=2, name="Leaver", email="leaver@example.com", password_hash="x", role_id=2, is_active=True))
    db.add(lm.LmsUser(id=3, name="Boss", email="boss@example.com", password_hash="x", role_id=3, is_active=True))
    db.commit()
    monkeypatch.setattr(user_repo, "lock_users", lambda *a, **k: None)  # SQLite has no advisory locks
    directory = [
        account("New.One@example.com", name="New One", employeeId="E100", department="sales", jobTitle="developer",
                givenName="New", surname="One", manager={"mail": "boss@example.com"}),
        account("kept@example.com", name="Other Name", officeLocation="Hyderabad", department="QA"),
        account("leaver@example.com", accountEnabled=False),
        account("boss@example.com", accountEnabled=False),
        account("visitor@other.com", userType="Guest"),
        account("closed@example.com", accountEnabled=False),
    ]
    monkeypatch.setattr(azure, "is_configured", lambda: True)
    monkeypatch.setattr(azure, "directory_users", lambda: directory)
    return admin_client("user.manage")


def stored(db, **by):
    db.expire_all()
    return db.query(lm.LmsUser).filter_by(**by).one_or_none()


def test_a_preview_changes_nothing(setup, db):
    out = setup.post(URL).json()  # dryRun defaults to true
    assert (out["dryRun"], out["created"], out["updated"], out["deactivated"], out["ignored"]) == (True, 1, 1, 1, 2)
    assert out["newUsers"] == [{"name": "New One", "email": "new.one@example.com"}]
    assert stored(db, email="new.one@example.com") is None
    assert stored(db, id=2).is_active


def test_the_sync_adds_fills_and_deactivates(setup, db):
    out = setup.post(URL, params={"dryRun": False}).json()
    assert (out["created"], out["updated"], out["deactivated"]) == (1, 1, 1)
    new = stored(db, email="new.one@example.com")
    assert (new.employee_code, new.department, new.designation, new.role_id, new.manager_user_id) == ("E100", "Sales", "Developer", 2, 3)
    kept = stored(db, id=1)
    assert (kept.name, kept.location, kept.department) == ("Kept Name", "Pune", "QA")  # only the empty field was filled
    assert not stored(db, id=2).is_active
    assert stored(db, id=3).is_active  # an admin is never deactivated by the sync
    assert any("boss@example.com" in line for line in out["skipped"])
    again = setup.post(URL, params={"dryRun": False}).json()
    assert (again["created"], again["updated"], again["deactivated"]) == (0, 0, 0)


def test_a_missing_azure_permission_is_explained(setup, monkeypatch):
    def refused():
        raise azure.AzureError("Microsoft answered 403", status=403)

    monkeypatch.setattr(azure, "directory_users", refused)
    answer = setup.post(URL)
    assert answer.status_code == 502 and "User.Read.All" in answer.json()["detail"]


def test_the_sync_needs_the_user_privilege(setup, admin_client):
    assert admin_client("settings.manage").post(URL).status_code == 403
