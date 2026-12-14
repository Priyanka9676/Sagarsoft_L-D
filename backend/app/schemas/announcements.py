"""Request / response bodies of course announcements."""
from __future__ import annotations

import uuid
from typing import Annotated

from pydantic import StringConstraints

from .common import CamelModel, UtcDateTime


class AnnouncementIn(CamelModel):
    course_id: int
    batch_id: uuid.UUID | None = None  # None: every learner of the course
    # lengths are checked after trimming, so spaces cannot make up the minimum
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]


class AnnouncementOut(CamelModel):
    id: int
    course_id: int
    course_name: str
    batch_id: uuid.UUID | None = None
    batch_name: str | None = None
    title: str
    message: str
    recipient_count: int
    is_active: bool
    posted_by: int | None = None
    posted_by_name: str | None = None
    created_at: UtcDateTime
