"""CORS: an origin is allowed when it is in KANVAS_CORS_ORIGINS or when its host is the tenant's own domain
(tenants.domain), decided per request."""
from contextvars import ContextVar
from urllib.parse import urlsplit

from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from starlette.datastructures import Headers
from starlette.types import Receive, Scope, Send

from .config import get_settings
from .database import ReadSessionLocal
from ..services import branding as brand_service


def origin_host(origin: str) -> str:
    """The `host[:port]` of a plain http(s) origin, as tenants.domain stores it; empty for anything else."""
    parts = urlsplit(origin)
    if parts.scheme not in ("http", "https") or parts.path or parts.query or parts.fragment:
        return ""
    return parts.netloc


def is_active_brand(db: Session, origin: str) -> bool:
    host = origin_host(origin)
    # No caching on purpose for now: one indexed lookup (tenants.domain is UNIQUE) per request that carries an unknown Origin.
    return bool(host) and brand_service.is_active_host(db, host)


def is_allowed_origin(origin: str, db: Session) -> bool:
    """The single place that decides whether a browser origin may call the API (CORS and the cookie-flow origin check)."""
    return origin in get_settings().cors_origins or is_active_brand(db, origin)


def _is_allowed_origin_own_session(origin: str) -> bool:
    if origin in get_settings().cors_origins:
        return True
    with ReadSessionLocal() as db:
        return is_active_brand(db, origin)


PUBLIC_BRAND_LOOKUP_PATH = "/api/brands/by-host"  # GET /api/brands/by-host (app/routers/public.py), readable from any origin

# The verdict for the request being handled. Starlette's CORSMiddleware asks `is_allowed_origin` synchronously and
# several times per request, but the answer needs a database round trip that must not block the event loop. So
# `__call__` resolves it once, off the loop, and the synchronous hook just reads it back.
_verdict: ContextVar[tuple[str, bool] | None] = ContextVar("cors_origin_verdict", default=None)


class DynamicCORSMiddleware(CORSMiddleware):
    """When the origin is accepted Starlette echoes that exact origin back (never `*`), which credentialed requests
    require."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        origin = Headers(scope=scope).get("origin") if scope["type"] == "http" else None
        if origin is None:
            await super().__call__(scope, receive, send)
            return
        # The one endpoint every origin may read: it is public, exposes presentation fields only, and is how a page
        # learns that its own domain is not active (`isUserDomainActive: false`). Behind the normal check that answer
        # would be blocked by the browser and look the same as the API being down.
        public = scope["path"] == PUBLIC_BRAND_LOOKUP_PATH and scope["method"] in ("GET", "OPTIONS")
        allowed = True if public else await run_in_threadpool(_is_allowed_origin_own_session, origin)
        token = _verdict.set((origin, allowed))
        try:
            await super().__call__(scope, receive, send)
        finally:
            _verdict.reset(token)

    def is_allowed_origin(self, origin: str) -> bool:
        verdict = _verdict.get()
        return verdict is not None and verdict[0] == origin and verdict[1]
