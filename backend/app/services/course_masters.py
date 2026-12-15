"""The master lists of grades and bands (Admin Panel > Course Categories) the columns and rows of the bands and grades chart."""
from __future__ import annotations

from fastapi import HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..core.security import AuthContext
from ..models import Band, Grade
from ..repositories import course_masters as repo
from ..schemas.platform import MasterIn, MasterOut, MasterUpdate
from . import audit

# {the list's name, which is also the Course column it fills: (model, the word for one of them)}
MASTERS = {"grades": (Grade, "grade"), "bands": (Band, "band")}


def _out(row) -> MasterOut:
    return MasterOut(id=row.id, name=row.name, status=row.status)


def list_all(ctx: AuthContext, kind: str) -> list[MasterOut]:
    return [_out(row) for row in repo.all_rows(ctx.db, MASTERS[kind][0])]


def _conflict(kind: str, name: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, f"{MASTERS[kind][1].capitalize()} '{name}' already exists")


def _save(ctx: AuthContext, request: Request | None, kind: str, row, action: str, details: dict) -> MasterOut:
    try:
        ctx.db.flush()
    except IntegrityError:  # the same name, saved by someone else at the same moment
        ctx.db.rollback()
        raise _conflict(kind, details["name"])
    word = MASTERS[kind][1]
    audit.record(
        ctx.db, request, action=f"{word}_{action}", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type=word, entity_id=row.id, details=details,
    )
    ctx.db.commit()
    return _out(row)


def create(ctx: AuthContext, request: Request | None, kind: str, body: MasterIn) -> MasterOut:
    model = MASTERS[kind][0]
    if repo.name_taken(ctx.db, model, body.name):
        raise _conflict(kind, body.name)
    row = model(name=body.name, is_active=True)
    repo.add(ctx.db, row)
    return _save(ctx, request, kind, row, "created", {"name": body.name})


def _rename_on_courses(db: Session, kind: str, old: str, new: str) -> None:
    for course in repo.all_courses(db):
        values = getattr(course, kind) or []
        if any(v.lower() == old.lower() for v in values):
            setattr(course, kind, [new if v.lower() == old.lower() else v for v in values])


def update(ctx: AuthContext, request: Request | None, kind: str, row_id: int, body: MasterUpdate) -> MasterOut:
    model, word = MASTERS[kind]
    row = repo.by_id(ctx.db, model, row_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{word.capitalize()} not found")
    changed = []
    if body.name is not None and body.name != row.name:
        if repo.name_taken(ctx.db, model, body.name, exclude_id=row_id):
            raise _conflict(kind, body.name)
        _rename_on_courses(ctx.db, kind, row.name, body.name)
        row.name = body.name
        changed.append("name")
    if body.status is not None and body.status != row.status:
        row.status = body.status
        changed.append("status")
    if not changed:
        return _out(row)
    return _save(ctx, request, kind, row, "updated", {"name": row.name, "changed": changed})
