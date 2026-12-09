"""Calendar: events in and out, and the user's time zone."""
from __future__ import annotations

import datetime as dt
import uuid
from datetime import datetime
from typing import Literal
from urllib.parse import urlparse

from pydantic import Field, field_validator

from ..core.enums import STORED_EVENT_TYPES, CalendarEventStatus, CalendarEventType
from .common import CamelModel, UtcDateTime

TITLE_MAX, DESCRIPTION_MAX, LOCATION_MAX, URL_MAX, REASON_MAX = 200, 2000, 200, 500, 500


def _blank_to_none(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


class _EventFields(CamelModel):
    """What an instructor sets on an event (the course and batch are chosen once, at creation)."""
    event_type: CalendarEventType
    title: str = Field(min_length=3, max_length=TITLE_MAX)
    description: str | None = Field(None, max_length=DESCRIPTION_MAX)
    location: str | None = Field(None, max_length=LOCATION_MAX)
    meeting_url: str | None = Field(None, max_length=URL_MAX)
    starts_at: datetime  # ISO 8601 with an offset ("...Z"); a value without one is taken as UTC
    ends_at: datetime | None = None  # required for every type but a deadline, which must not have one

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 3:
            raise ValueError("Enter a title of 3 characters or more")
        return v

    @field_validator("description", "location")
    @classmethod
    def _optional_text(cls, v: str | None) -> str | None:
        return _blank_to_none(v)

    @field_validator("meeting_url")
    @classmethod
    def _url(cls, v: str | None) -> str | None:
        v = _blank_to_none(v)
        if v is None:
            return None
        parsed = urlparse(v)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or any(c.isspace() for c in v):
            raise ValueError("Enter a full web address starting with https://")
        return v

    @field_validator("event_type")
    @classmethod
    def _stored_type(cls, v: CalendarEventType) -> CalendarEventType:
        if v not in STORED_EVENT_TYPES:
            raise ValueError("Course completion deadlines come from the batches; they cannot be added by hand")
        return v


class CalendarEventIn(_EventFields):
    course_id: int
    batch_id: uuid.UUID | None = None  # None: every learner of the course


class CalendarEventUpdate(_EventFields):
    """The whole event as it should be. A different start or end is a reschedule; anything else is an update."""


class CalendarEventCancel(CamelModel):
    reason: str | None = Field(None, max_length=REASON_MAX)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str | None) -> str | None:
        return _blank_to_none(v)


class CalendarEventOut(CamelModel):
    """One entry of the calendar: an event (source `event`) or a batch's completion deadline (source `batch`, read-only,
    an all-day entry on `date`)."""
    key: str  # unique in a listing: "event-<id>" or "batch-<batch id>"
    source: Literal["event", "batch"]
    id: int | None = None  # the event id (source `event`)
    event_type: CalendarEventType
    title: str
    description: str | None = None
    location: str | None = None
    meeting_url: str | None = None
    course_id: int
    course_name: str
    batch_id: uuid.UUID | None = None
    batch_name: str | None = None
    all_day: bool = False
    starts_at: UtcDateTime | None = None  # timed entries
    ends_at: UtcDateTime | None = None
    date: dt.date | None = None  # all-day entries: the day, the same in every time zone
    status: CalendarEventStatus = CalendarEventStatus.SCHEDULED
    reschedule_count: int = 0
    previous_starts_at: UtcDateTime | None = None
    cancel_reason: str | None = None
    cancelled_at: UtcDateTime | None = None
    learner_count: int | None = None  # batch deadlines in the managers' view
    enrollment_id: int | None = None  # the learner's own view: their course page
    created_by_name: str | None = None
    updated_at: UtcDateTime | None = None


class CalendarEventsOut(CamelModel):
    items: list[CalendarEventOut]
    time_zone: str  # the zone the caller sees times in


class CalendarEventSaved(CamelModel):
    event: CalendarEventOut
    notified: int  # people told about it (0 when the notification type is switched off)


class TimeZoneIn(CamelModel):
    time_zone: str | None = Field(None, max_length=64)  # None or "": back to the organisation's
