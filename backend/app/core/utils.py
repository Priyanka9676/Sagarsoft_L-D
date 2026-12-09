"""Time, money and string helpers. Output formats mirror what the React frontend renders."""
import calendar
import uuid
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

_display_tz: ZoneInfo | timezone = timezone.utc


def utcnow() -> datetime:
    """Naive UTC 'now' - every DateTime column in the database is stored as naive UTC."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def set_display_tz(name: str) -> None:
    global _display_tz
    try:
        _display_tz = ZoneInfo(name)
    except Exception:
        _display_tz = timezone.utc


def to_local(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc).astimezone(_display_tz)


def fmt_datetime(dt: datetime | None) -> str:
    return to_local(dt).strftime("%d %b %Y %H:%M") if dt else "—"


def add_months(d: datetime | date, months: int) -> datetime | date:
    month_index = d.month - 1 + months
    year = d.year + month_index // 12
    month = month_index % 12 + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return d.replace(year=year, month=month, day=day)


# ---- input parsing and safe text
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def parse_batch_id(value) -> uuid.UUID | None:
    """The batch id in `value`, or None when it is not a UUID. No HTTP concerns: callers choose 404 or 422."""
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        return None


def filter_value(value: str | None) -> str | None:
    """A location / department filter: missing, blank or "ALL" (any case) means no filter."""
    value = (value or "").strip()
    return None if not value or value.upper() == "ALL" else value


def escape_like(text: str) -> str:
    """Escape LIKE wildcards so user input is matched literally (use with `escape="\\\\"`)."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def csv_cell(value) -> str:
    """Cell text with spreadsheet formula injection neutralised: a value starting with = + - @ (or tab/CR)
    is prefixed with '. None becomes an empty string."""
    s = "" if value is None else str(value)
    return "'" + s if s.startswith(_CSV_FORMULA_PREFIXES) else s
