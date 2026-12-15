"""Who a course is for: the bands and grades chart. An employee's designation places them in one organisation, band and
grade; a course lists the organisation and the chart boxes it is for (none = everyone)."""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from ..core.security import AuthContext
from ..models import Band, Course, Grade, LmsUser
from ..repositories import audience as repo

DESIGNATION_RULE = "must be one of the designations in the list"


def _invalid(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


def _cell(band_id: int, grade_id: int) -> str:
    return f"{band_id}:{grade_id}"


def _ids(cell: str) -> tuple[int, int]:
    band_id, grade_id = cell.split(":")
    return int(band_id), int(grade_id)


# ------------------------------------------------------------------------------------------------ designations
def designations_by_lower_name(db: Session) -> dict[str, str]:
    return {t.name.lower(): t.name for t in repo.titles(db)}


def checked_designation(db: Session, value: str | None, current: str | None = None) -> str | None:
    """`value` spelled as the list spells it, or None when none was given. The designation someone already has is kept
    even when it is not in the list, so editing their other details still works."""
    if not value:
        return None
    if current and value.lower() == current.strip().lower():
        return current
    name = designations_by_lower_name(db).get(value.lower())
    if name is None:
        raise _invalid(f"Designation {DESIGNATION_RULE}")
    return name


def title_list(ctx: AuthContext) -> list[dict]:
    return [{"name": n, "org": o, "band": b, "grade": g} for n, o, b, g in repo.title_rows(ctx.db)]


# ------------------------------------------------------------------------------------------------ courses
def chart(db: Session) -> dict:
    """What the course form draws the grid from."""
    def active(model):
        return [{"id": row.id, "name": row.name} for row in repo.chart_rows(db, model) if row.is_active]

    return {
        "bands": active(Band), "grades": active(Grade),
        "titles": [{"name": t.name, "org": t.org, "band_id": t.band_id, "grade_id": t.grade_id} for t in repo.titles(db)],
    }


def resolve(db: Session, org: str | None, cells: list[str], current: list[str] | None = None) -> dict:
    """The course columns for a chosen audience. A box nobody can sit in (no job title of that organisation) is
    refused, unless the course already has it."""
    real = {_cell(t.band_id, t.grade_id) for t in repo.titles(db) if org is None or t.org == org}
    if any(c not in real and c not in (current or []) for c in cells):
        raise _invalid("No job title sits at one of the selected bands and grades. Please pick from the chart.")
    ordered = sorted(set(cells), key=_ids)
    bands = {r.id: r.name for r in repo.chart_rows(db, Band)}
    grades = {r.id: r.name for r in repo.chart_rows(db, Grade)}
    return {
        "audience_org": org, "audience_cells": ordered,
        "bands": [bands[i] for i in sorted({_ids(c)[0] for c in ordered})],
        "grades": [grades[i] for i in sorted({_ids(c)[1] for c in ordered})],
    }


def viewer(ctx: AuthContext) -> repo.Viewer | None:
    """None for whoever manages courses or batches: they see every course."""
    if ctx.has("content.view") or ctx.has("batch.manage"):
        return None
    title = repo.title_named(ctx.db, ctx.user.designation) if ctx.user.designation else None
    if title is None:
        return repo.Viewer(ctx.user_id)
    return repo.Viewer(ctx.user_id, title.org, _cell(title.band_id, title.grade_id))


def allowed_designations(db: Session, course: Course) -> list[str] | None:
    """The designations (lower case) that may be assigned the course; None when it is open to everyone."""
    cells = set(course.audience_cells or [])
    if course.audience_org is None and not cells:
        return None
    return [
        t.name.lower() for t in repo.titles(db)
        if course.audience_org in (None, t.org) and (not cells or _cell(t.band_id, t.grade_id) in cells)
    ]


def require_in_audience(db: Session, course: Course, users: list[LmsUser]) -> None:
    allowed = allowed_designations(db, course)
    if allowed is None:
        return
    if any((u.designation or "").strip().lower() not in allowed for u in users):
        raise _invalid("Some of the selected employees are not in this course's bands and grades")
