"""Screens split off an older privilege stay open on a database that does not have the new privilege yet."""
from app.core import security


def _privileges(monkeypatch, granted: set[str], in_catalog: set[str]) -> set[str]:
    monkeypatch.setattr(security.role_repo, "privilege_rows", lambda db, role_id: [(c, True, True) for c in granted])
    monkeypatch.setattr(security.role_repo, "existing_codes", lambda db, codes: codes & in_catalog)
    return security.AuthContext(user=None, role_id=1, role_code="employee", claims={}, db=None).privileges


def test_an_older_privilege_keeps_the_screen_until_the_new_one_exists(monkeypatch):
    got = _privileges(monkeypatch, {"learning.view"}, in_catalog=set())
    assert got == {"learning.view", "training_history.view", "calendar.view", "course_catalog.view"}


def test_once_the_privilege_exists_only_the_database_decides(monkeypatch):
    got = _privileges(monkeypatch, {"learning.view"}, in_catalog={"training_history.view", "calendar.view", "course_catalog.view"})
    assert got == {"learning.view"}


def test_nothing_is_added_without_an_older_privilege(monkeypatch):
    assert _privileges(monkeypatch, {"dashboard.view"}, in_catalog=set()) == {"dashboard.view"}
