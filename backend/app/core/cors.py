"""CORS: an origin may call the API only when it is listed in KANVAS_CORS_ORIGINS."""
from .config import get_settings


def is_allowed_origin(origin: str) -> bool:
    """The single place that decides whether a browser origin may use the cookie flows (sign-in, refresh)."""
    return origin in get_settings().cors_origins
