"""Request / response bodies of announcements."""
from __future__ import annotations

import uuid
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator, model_validator

from .common import CamelModel, UtcDateTime

AudienceType = Literal["all", "roles", "course", "people"]
Priority = Literal["normal", "important"]
MAX_PEOPLE = 500

Names = Annotated[list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]], Field(max_length=60)]


class AudienceIn(CamelModel):
    """Who an announcement is for. `course` reaches a course's active learners (one batch when `batch_id` is given),
    `roles` the active users of those roles, `all` every active user, `people` the chosen users. For `all` and `roles`,
    `departments` and `locations` narrow it further (a user must match each list that is not empty)."""
    audience_type: AudienceType = "course"
    course_id: int | None = None
    batch_id: uuid.UUID | None = None  # None: every learner of the course
    roles: Names = []
    departments: Names = []
    locations: Names = []
    user_ids: Annotated[list[int], Field(max_length=MAX_PEOPLE)] = []

    @field_validator("roles", "departments", "locations", mode="after")
    @classmethod
    def _unique(cls, v: list[str]) -> list[str]:
        return list(dict.fromkeys(v))

    @model_validator(mode="after")
    def _complete(self):
        if self.audience_type == "course" and self.course_id is None:
            raise ValueError("Choose a course")
        if self.audience_type == "roles" and not self.roles:
            raise ValueError("Choose at least one role")
        if self.audience_type == "people" and not self.user_ids:
            raise ValueError("Choose at least one person")
        return self


class AnnouncementIn(AudienceIn):
    priority: Priority = "normal"
    # lengths are checked after trimming, so spaces cannot make up the minimum
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]


class AudiencePreviewOut(CamelModel):
    """What posting to the audience would do right now."""
    count: int
    label: str
    sample: list[str]  # the first few names
    in_app: bool  # the notification type's channels, from the notification settings
    email: bool  # on, and a mail account is connected
    enabled: bool  # False: the announcement type is switched off, nobody would get it


class AudienceAnnouncementOut(CamelModel):
    roles: list[str] = []
    departments: list[str] = []
    locations: list[str] = []
    user_ids: list[int] = []


class AnnouncementOut(CamelModel):
    id: int
    audience_type: AudienceType = "course"
    audience_label: str = ""
    audience: AudienceAnnouncementOut = AudienceAnnouncementOut()
    priority: Priority = "normal"
    course_id: int | None = None
    course_name: str | None = None
    batch_id: uuid.UUID | None = None
    batch_name: str | None = None
    title: str
    message: str
    recipient_count: int
    is_active: bool
    posted_by: int | None = None
    posted_by_name: str | None = None
    created_at: UtcDateTime


class RoleOptionOut(CamelModel):
    code: str
    name: str
    count: int


class NamedCountOut(CamelModel):
    name: str
    count: int


class AudienceOptionsOut(CamelModel):
    """The choices of the audience pickers, each with how many active people it holds."""
    everyone: int
    roles: list[RoleOptionOut]
    departments: list[NamedCountOut]
    locations: list[NamedCountOut]


class PersonOut(CamelModel):
    id: int
    name: str
    email: str | None = None
    department: str | None = None
    role_name: str | None = None
