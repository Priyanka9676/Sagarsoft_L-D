"""Course categories (Admin Panel > Categories): the list of categories under the four category types."""
from __future__ import annotations

import re

from fastapi import HTTPException, Request, status
from sqlalchemy.exc import IntegrityError

from ..core.constants import CATEGORY_TYPES
from ..models import CourseCategory
from ..repositories import categories as repo
from ..schemas.platform import CategoryIn, CategoryOut, CategoryUpdate
from ..core.security import AuthContext
from . import audit

_CLEARABLE = {"code", "description"}


def _code_key(code: str | None) -> tuple[str, int, str]:
    """B2 sorts before B10: the letters, then the number compared as a number."""
    m = re.match(r"^([A-Za-z]*)(\d*)$", code or "")
    letters, digits = m.groups() if m else (code or "", "")
    return (letters, int(digits) if digits else 0, code or "")


def _order(c: CourseCategory):
    return (CATEGORY_TYPES.index(c.type) if c.type in CATEGORY_TYPES else len(CATEGORY_TYPES), _code_key(c.code), c.name.lower())


def _out(c: CourseCategory, counts: dict[str, int]) -> CategoryOut:
    return CategoryOut(
        id=c.id, name=c.name, type=c.type, code=c.code, description=c.description, status=c.status,
        course_count=counts.get(c.type, 0),
    )


def list_all(ctx: AuthContext) -> list[CategoryOut]:
    counts = repo.course_counts(ctx.db)
    return [_out(c, counts) for c in sorted(repo.all_categories(ctx.db), key=_order)]


def _conflict(name: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, f"Category '{name}' already exists")


def _save(ctx: AuthContext, request: Request | None, category: CourseCategory, action: str, details: dict) -> CategoryOut:
    try:
        ctx.db.flush()
    except IntegrityError:  # the same name, saved by someone else at the same moment
        ctx.db.rollback()
        raise _conflict(details["name"])
    audit.record(
        ctx.db, request, action=action, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="course_category", entity_id=category.id, details=details,
    )
    ctx.db.commit()
    return _out(category, repo.course_counts(ctx.db))


def create(ctx: AuthContext, request: Request | None, body: CategoryIn) -> CategoryOut:
    if repo.name_taken(ctx.db, body.name):
        raise _conflict(body.name)
    category = CourseCategory(
        name=body.name, type=body.type, code=body.code or None, description=body.description or None, is_active=True,
    )
    repo.add(ctx.db, category)
    return _save(ctx, request, category, "course_category_created", {"name": body.name, "type": body.type})


def update(ctx: AuthContext, request: Request | None, category_id: int, body: CategoryUpdate) -> CategoryOut:
    category = repo.by_id(ctx.db, category_id)
    if category is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Category not found")
    changes = {
        field: (value or None) if field in _CLEARABLE else value
        for field, value in body.model_dump(exclude_unset=True).items()
        if value is not None or field in _CLEARABLE
    }
    if "name" in changes and repo.name_taken(ctx.db, changes["name"], exclude_id=category_id):
        raise _conflict(changes["name"])
    if "status" in changes:  # the API's Active / Inactive switch is the is_active column
        changes["is_active"] = changes.pop("status") == "Active"
    changed = {f: v for f, v in changes.items() if getattr(category, f) != v}
    if not changed:
        return _out(category, repo.course_counts(ctx.db))
    for field, value in changed.items():
        setattr(category, field, value)
    return _save(ctx, request, category, "course_category_updated", {"name": category.name, "changed": sorted(changed)})
