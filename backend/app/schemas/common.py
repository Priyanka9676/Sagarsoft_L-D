"""Shared schema pieces: the camelCase base model, UTC datetimes, paging, date ranges and file downloads."""
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Generic, Literal, TypeVar

from fastapi import HTTPException, Query
from pydantic import BaseModel, ConfigDict, PlainSerializer
from pydantic.alias_generators import to_camel
from sqlalchemy import Select

ALLOWED_PAGE_SIZES = (5, 10, 15, 20, 25, 30)
HEX_COLOR_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
ActiveState = Literal["Active", "Inactive"]


def _iso_z(dt: datetime) -> str:
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt.isoformat(timespec="seconds") + "Z"  # the database stores naive UTC


UtcDateTime = Annotated[datetime, PlainSerializer(_iso_z, return_type=str, when_used="json")]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


@dataclass
class DateRange:
    """An inclusive [date_from, date_to] filter; either end may be open. `apply` narrows a query on a datetime column."""
    date_from: date | None = None
    date_to: date | None = None

    def bounds(self) -> tuple[datetime | None, datetime | None]:
        lo = datetime.combine(self.date_from, datetime.min.time()) if self.date_from else None
        # the last day of the calendar has no day after it: nothing to cut off
        hi = datetime.combine(self.date_to + timedelta(days=1), datetime.min.time()) if self.date_to and self.date_to < date.max else None
        return lo, hi

    def apply(self, stmt: Select, column) -> Select:
        lo, hi = self.bounds()
        if lo is not None:
            stmt = stmt.where(column >= lo)
        if hi is not None:
            stmt = stmt.where(column < hi)
        return stmt


def date_range(
    date_from: date | None = Query(None, alias="dateFrom"), date_to: date | None = Query(None, alias="dateTo")
) -> DateRange:
    """The ?dateFrom=&dateTo= query of a report, as a DateRange (422 when the ends are the wrong way round)."""
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "dateFrom must be on or before dateTo")
    return DateRange(date_from, date_to)


@dataclass(frozen=True)
class FileDownload:
    """A generated file passed from a service to its route: the name to download it as, and its bytes. The route picks the
    content type and builds the response."""
    filename: str
    content: bytes


T = TypeVar("T")


class Paged(CamelModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


class PageParams:
    """?page=1&pageSize=15 (pageSize in 5,10,15,20,25,30)."""

    def __init__(self, page: int = Query(1, ge=1), page_size: int = Query(15, alias="pageSize")):
        if page_size not in ALLOWED_PAGE_SIZES:
            raise HTTPException(422, f"pageSize must be one of {', '.join(map(str, ALLOWED_PAGE_SIZES))}")
        self.page = page
        self.page_size = page_size

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


def paged(items: list, total: int, p: PageParams) -> dict:
    return {"items": items, "total": total, "page": p.page, "pageSize": p.page_size}
