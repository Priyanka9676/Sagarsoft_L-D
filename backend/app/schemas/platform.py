"""Schemas of the application's own administration: course categories and the audit log."""
from typing import Annotated, Any, Literal

from pydantic import StringConstraints

from .common import CamelModel, Paged, UtcDateTime

CategoryType = Literal["Organization-wide", "Function-based", "Role-based", "Industry and sector"]
CategoryName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
CategoryCode = Annotated[str, StringConstraints(strip_whitespace=True, max_length=10)]
CategoryText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]


class CategoryOut(CamelModel):
    id: int
    name: str
    type: str
    code: str | None = None
    description: str | None = None
    status: str
    course_count: int = 0  # courses of this category's type (a course is tagged with a type, not with one category)


class CategoryIn(CamelModel):
    name: CategoryName
    type: CategoryType
    code: CategoryCode | None = None
    description: CategoryText | None = None


class CategoryUpdate(CamelModel):
    """Fields not sent are left alone; `code` and `description` can be cleared by sending null."""

    name: CategoryName | None = None
    type: CategoryType | None = None
    code: CategoryCode | None = None
    description: CategoryText | None = None
    status: Literal["Active", "Inactive"] | None = None


class AuditEntryOut(CamelModel):
    id: int
    created_at: UtcDateTime
    action: str
    entity_type: str | None = None
    entity_id: str | None = None
    outcome: str
    performed_by: str | None = None  # the user's name; None for something nobody signed in did (a failed login)
    role: str | None = None
    ip_address: str | None = None
    details: dict[str, Any] | None = None


class AuditPageOut(Paged[AuditEntryOut]):
    entity_types: list[str]  # what the list can be filtered by
