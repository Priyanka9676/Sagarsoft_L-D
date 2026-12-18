"""Sign in with Microsoft. The API runs the authorization code flow (with PKCE) itself: /sso/login sends the browser to
Microsoft, /sso/callback checks what comes back, starts a normal session (the same refresh cookie as email login) and
sends the browser back to the web app.

Only people who already have an active account here may sign in, matched by email; nothing is created by signing in."""
from __future__ import annotations

import base64
import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import jwt
from fastapi import HTTPException, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.cors import is_allowed_origin
from ..core.enums import AuditOutcome
from ..core.security import ALL_ROLES
from ..repositories import users as user_repo
from . import audit, auth, azure
from .emails import normalize_email

log = logging.getLogger("kanvas")

STATE_COOKIE = "lms_sso"
STATE_PATH = "/lms/auth/sso"
STATE_AUDIENCE = "lms-sso"  # not the access token's audience, so one can never stand in for the other
STATE_SECONDS = 600


def _web_app_url(return_to: str | None) -> str:
    """Where to send the browser back: the origin it came from when that is an allowed one, never anywhere else."""
    s = get_settings()
    if return_to:
        parts = urlsplit(return_to)
        origin = f"{parts.scheme}://{parts.netloc}"
        if parts.scheme in ("http", "https") and is_allowed_origin(origin):
            return origin
    return (s.lms_app_url or (s.cors_origins[0] if s.cors_origins else "")).rstrip("/")


def _web_app_path(return_to: str | None) -> str:
    """The page to open after signing in (an e-mail's link led there): the path of `return_to` when its origin is an
    allowed one, else the home page."""
    if return_to:
        parts = urlsplit(return_to)
        if parts.path.startswith("/") and is_allowed_origin(f"{parts.scheme}://{parts.netloc}"):
            return f"{parts.path}?{parts.query}" if parts.query else parts.path
    return "/"


def _challenge(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")


def start(return_to: str | None) -> RedirectResponse:
    if not azure.is_configured():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Microsoft sign-in is not set up")
    s = get_settings()
    state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    pending = jwt.encode(
        {
            "state": state, "nonce": nonce, "verifier": verifier, "app": _web_app_url(return_to), "path": _web_app_path(return_to),
            "aud": STATE_AUDIENCE,
            "exp": datetime.now(timezone.utc) + timedelta(seconds=STATE_SECONDS),
        },
        s.lms_jwt_secret, algorithm=s.lms_jwt_algorithm,
    )
    response = RedirectResponse(
        azure.authorize_url(state=state, nonce=nonce, code_challenge=_challenge(verifier)), status.HTTP_302_FOUND
    )
    # lax: the callback is a top-level navigation coming from Microsoft, which lax cookies go with
    response.set_cookie(
        STATE_COOKIE, pending, max_age=STATE_SECONDS, path=STATE_PATH, httponly=True, secure=s.lms_cookie_secure, samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"
    return response


def _pending(request: Request, state: str | None) -> dict | None:
    """What /sso/login remembered for this browser, only if the state that came back is the one it sent."""
    s = get_settings()
    try:
        found = jwt.decode(
            request.cookies.get(STATE_COOKIE) or "", s.lms_jwt_secret, algorithms=[s.lms_jwt_algorithm], audience=STATE_AUDIENCE,
        )
    except jwt.PyJWTError:
        return None
    return found if state and secrets.compare_digest(found["state"], state) else None


def _back(app_url: str, path: str) -> RedirectResponse:
    response = RedirectResponse(f"{app_url}{path}", status.HTTP_302_FOUND)
    response.delete_cookie(STATE_COOKIE, path=STATE_PATH)
    response.headers["Cache-Control"] = "no-store"
    return response


def callback(db: Session, request: Request, code: str | None, state: str | None, error: str | None) -> RedirectResponse:
    """Always answers with a redirect: the user is a browser here. A refusal goes to the sign-in page with ?sso=<reason>."""
    pending = _pending(request, state)
    if pending is None:
        return _back(_web_app_url(None), "/login?sso=expired")
    app_url = pending["app"]
    if error or not code or not azure.is_configured():
        return _back(app_url, "/login?sso=cancelled")
    try:
        claims = azure.redeem_code(code, code_verifier=pending["verifier"], nonce=pending["nonce"])
    except azure.AzureError as e:
        log.warning("Microsoft sign-in failed: %s", e)
        return _back(app_url, "/login?sso=failed")

    user = None
    for claim in ("preferred_username", "email"):
        address = str(claims.get(claim) or "")
        if "@" in address:
            user = user_repo.by_email(db, normalize_email(address))
        if user is not None:
            break
    if user is None:
        audit.record(
            db, request, action="login", actor_user_id=None, outcome=AuditOutcome.FAILURE,
            details={"loginBy": "microsoft", "reason": "not_found"},
        )
        db.commit()
        return _back(app_url, "/login?sso=not_registered")
    loaded = user_repo.load_active_user(db, user.id)
    if loaded is None or loaded[1].code not in ALL_ROLES:
        audit.record(
            db, request, action="login", actor_user_id=user.id, outcome=AuditOutcome.DENIED,
            details={"loginBy": "microsoft"},
        )
        db.commit()
        return _back(app_url, "/login?sso=inactive")
    user, role = loaded
    response = _back(app_url, pending.get("path") or "/")
    auth.start_session(db, request, response, user, role.code, details={"loginBy": "microsoft"})
    return response
