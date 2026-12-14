"""Departments: a user's and a policy's department is picked from the departments table."""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from ..core.security import AuthContext
from ..repositories import departments as repo

DEPARTMENT_RULE = "must be one of the departments in the list"


def list_names(ctx: AuthContext) -> list[str]:
    return repo.active_names(ctx.db)


def by_lower_name(db: Session) -> dict[str, str]:
    """{lower-case name: the name as listed} of the active departments."""
    return {name.lower(): name for name in repo.active_names(db)}


def checked(db: Session, value: str | None, current: str | None = None) -> str | None:
    """`value` spelled as the list spells it, or None when none was given. The department someone already has is kept
    even when it is not (or no longer) in the list, so editing their other details still works."""
    if not value:
        return None
    if current and value.lower() == current.strip().lower():
        return current
    name = by_lower_name(db).get(value.lower())
    if name is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Department {DEPARTMENT_RULE}")
    return name
