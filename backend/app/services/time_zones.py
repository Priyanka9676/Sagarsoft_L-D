"""Each user's time zone: an IANA name chosen by the user, else the organisation's (constants.DISPLAY_TIMEZONE). The database
keeps naive UTC; these helpers turn a stored moment into what a given user reads."""
from __future__ import annotations

from datetime import date, datetime, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from ..core.constants import DISPLAY_TIMEZONE
from ..models import LmsUser

MAX_NAME = 64


@lru_cache(maxsize=512)
def _zone(name: str) -> ZoneInfo | None:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        return None


def is_valid(name: str) -> bool:
    """A known IANA zone name ("Asia/Kolkata", "UTC", the older aliases such as "Asia/Calcutta" too)."""
    return bool(name) and len(name) <= MAX_NAME and "\\" not in name and _zone(name) is not None


def organisation_zone_name() -> str:
    return DISPLAY_TIMEZONE if is_valid(DISPLAY_TIMEZONE) else "UTC"


def zone_name_of(user: LmsUser | None) -> str:
    """The zone the user sees times in."""
    name = getattr(user, "time_zone", None)
    return name if name and is_valid(name) else organisation_zone_name()


def zone_of(user: LmsUser | None) -> ZoneInfo:
    return _zone(zone_name_of(user)) or ZoneInfo("UTC")


def local(dt: datetime, zone: ZoneInfo) -> datetime:
    """A stored (naive UTC) moment in `zone`."""
    return dt.replace(tzinfo=timezone.utc).astimezone(zone)


def local_date(dt: datetime, zone: ZoneInfo) -> date:
    return local(dt, zone).date()


def to_naive_utc(dt: datetime) -> datetime:
    """What a request's datetime is stored as: an aware one converted to UTC; a naive one is taken as UTC already."""
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.replace(microsecond=0)


def _abbr(d: datetime) -> str:
    return d.strftime("%Z") or d.strftime("UTC%z")


def fmt_span(starts_at: datetime, ends_at: datetime | None, zone: ZoneInfo) -> str:
    """'Fri, 05 Dec 2026, 15:00 - 16:30 IST'; a span over midnight names both days; a deadline is just the moment."""
    s = local(starts_at, zone)
    text = s.strftime("%a, %d %b %Y, %H:%M")
    if ends_at is not None:
        e = local(ends_at, zone)
        text += " - " + (e.strftime("%H:%M") if e.date() == s.date() else e.strftime("%a, %d %b %Y, %H:%M"))
    return f"{text} {_abbr(s)}"
