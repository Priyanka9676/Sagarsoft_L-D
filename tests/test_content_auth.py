"""The SCORM player is authorised with the one access JWT, carried in an HttpOnly cookie (the player is an iframe and
cannot send an Authorization header): launch sets it, every player request re-checks it against the database, and it is
renewed on the way out once half its lifetime has passed."""
from __future__ import annotations

import pytest

from app import models as m
from app.core.config import get_settings
from app.core.security import CONTENT_TOKEN_COOKIE, LAUNCH_COOKIE, create_access_token, decode_access_token
from app.services import content

from .conftest import PACKAGE_ID, World as W


@pytest.fixture()
def player(db, world, public_client, monkeypatch):
    """The test client after Ann (an employee) launched course C010; plain-http test cookies."""
    s = get_settings()
    monkeypatch.setattr(s, "lms_cookie_secure", False)
    monkeypatch.setattr(s, "lms_launch_cookie_samesite", "lax")
    db.get(m.Role, 1).code = "employee"
    db.add(m.Privilege(id=1, code="learning.launch", name="Launch courses", module="learning"))
    db.add(m.RolePrivilege(role_id=1, privilege_id=1))  # the employee role's default: launch, but not content.view
    db.commit()
    public_client.cookies.clear()
    r = public_client.post(f"/lms/content/{W.live}/launch", json={"enrollmentId": W.enr_a}, headers=bearer(db, W.learner_a))
    assert r.status_code == 200, r.text
    return public_client


def bearer(db, user_id: int, role: str = "employee") -> dict:
    user = db.get(m.LmsUser, user_id)
    token, _ = create_access_token(user.id, role, user.token_epoch, f"U{user.id}")
    return {"Authorization": f"Bearer {token}"}


def test_launch_puts_the_access_token_and_the_launch_in_cookies(player):
    claims = decode_access_token(player.cookies[CONTENT_TOKEN_COOKIE])  # the very same kind of JWT as the Bearer one
    assert claims["uid"] == W.learner_a and claims["role"] == "employee"
    assert player.cookies[LAUNCH_COOKIE] == f"{W.enr_a}:{PACKAGE_ID}"


def test_the_player_session_is_checked_on_every_request(player):
    assert player.post(f"/lms/content/{W.live}/session").status_code == 204
    assert player.post(f"/lms/content/{W.spare}/session").status_code == 403  # the launch is for another course


def test_without_the_cookies_the_player_asks_for_a_new_launch(player):
    player.cookies.delete(CONTENT_TOKEN_COOKIE)
    assert player.post(f"/lms/content/{W.live}/session").status_code == 401


def test_a_password_change_ends_the_player_session_too(player, db):
    db.get(m.LmsUser, W.learner_a).token_epoch += 1
    db.commit()
    assert player.post(f"/lms/content/{W.live}/session").status_code == 401


def test_an_employee_cannot_turn_a_launch_into_a_preview(player, db):
    assert player.post(f"/lms/content/{W.live}/preview", json={}, headers=bearer(db, W.learner_a)).status_code == 403
    player.cookies.set(LAUNCH_COOKIE, f"preview:{PACKAGE_ID}", path="/lms/content")
    assert player.post(f"/lms/content/{W.live}/session").status_code == 403


def test_the_cookie_is_renewed_once_half_its_life_has_passed(player, monkeypatch):
    first = player.post(f"/lms/content/{W.live}/session")
    assert CONTENT_TOKEN_COOKIE not in first.cookies  # fresh: nothing to renew
    monkeypatch.setattr(content, "remaining_seconds", lambda claims: 60)
    renewed = player.post(f"/lms/content/{W.live}/session")
    assert renewed.status_code == 204 and decode_access_token(renewed.cookies[CONTENT_TOKEN_COOKIE])["uid"] == W.learner_a


def test_the_player_page_keeps_its_session_alive():
    from app.services.player_page import keep_alive_script

    assert f"/lms/content/{W.live}/session" in keep_alive_script(W.live)
