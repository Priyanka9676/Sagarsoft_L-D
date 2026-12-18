"""course_announcements queries, and the lookups of who an announcement can be sent to (read-only)."""
from __future__ import annotations

import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..models import Course, Batch, CourseAnnouncement, LmsUser, Role

PEOPLE_LIMIT = 20


def add(db: Session, announcement: CourseAnnouncement) -> None:
    db.add(announcement)


def _query():
    """(announcement, course name, poster's name). A course is only there for a course announcement."""
    return (
        select(CourseAnnouncement, Course.name, LmsUser.name)
        .outerjoin(Course, Course.id == CourseAnnouncement.course_id)
        .outerjoin(LmsUser, LmsUser.id == CourseAnnouncement.created_by)
    )


def page(
    db: Session, *, course_id: int | None, audience_type: str | None, include_withdrawn: bool, limit: int, offset: int,
):
    stmt = _query()
    if course_id is not None:
        stmt = stmt.where(CourseAnnouncement.course_id == course_id)
    if audience_type:
        stmt = stmt.where(CourseAnnouncement.audience_type == audience_type)
    if not include_withdrawn:
        stmt = stmt.where(CourseAnnouncement.is_active.is_(True))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(CourseAnnouncement.created_at.desc(), CourseAnnouncement.id.desc()).limit(limit).offset(offset)
    ).all()
    return rows, total


def get(db: Session, announcement_id: int):
    return db.execute(_query().where(CourseAnnouncement.id == announcement_id)).first()


def batch_names(db: Session, batch_ids) -> dict[uuid.UUID, str]:
    ids = {b for b in batch_ids if b is not None}
    if not ids:
        return {}
    rows = db.execute(
        select(Batch.batch_id, func.min(Batch.name)).where(Batch.batch_id.in_(list(ids)))
        .group_by(Batch.batch_id)
    )
    return {b: n for b, n in rows}


# ------------------------------------------------------------------------------------------------ audiences
def _active_people():
    """Active users whose role is active too."""
    return (
        select(LmsUser.id, LmsUser.name)
        .join(Role, Role.id == LmsUser.role_id)
        .where(LmsUser.is_active.is_(True), Role.is_active.is_(True))
    )


def people_matching(
    db: Session, *, role_codes: list[str] | None = None, departments: list[str] | None = None,
    locations: list[str] | None = None, exclude_user_id: int | None = None,
) -> list[tuple[int, str]]:
    """(user id, name) of the active people with one of the roles, in one of the departments and at one of the
    locations; a list that is empty or None does not narrow."""
    stmt = _active_people()
    if role_codes:
        stmt = stmt.where(Role.code.in_(role_codes))
    if departments:
        stmt = stmt.where(LmsUser.department.in_(departments))
    if locations:
        stmt = stmt.where(LmsUser.location.in_(locations))
    if exclude_user_id is not None:
        stmt = stmt.where(LmsUser.id != exclude_user_id)
    return [(int(i), n) for i, n in db.execute(stmt.order_by(LmsUser.name, LmsUser.id))]


def people_by_ids(db: Session, user_ids: list[int]) -> list[tuple[int, str]]:
    """(user id, name) of those of the users who are active, in the order of `user_ids`."""
    if not user_ids:
        return []
    found = {int(i): n for i, n in db.execute(_active_people().where(LmsUser.id.in_(user_ids)))}
    return [(i, found[i]) for i in dict.fromkeys(user_ids) if i in found]


def role_names(db: Session, codes: list[str]) -> dict[str, str]:
    """{code: name} of the active roles among `codes`."""
    if not codes:
        return {}
    return {c: n for c, n in db.execute(select(Role.code, Role.name).where(Role.code.in_(codes), Role.is_active.is_(True)))}


def role_counts(db: Session) -> list[tuple[str, str, int]]:
    """(code, name, active users) of every active role, those with the most people first."""
    rows = db.execute(
        select(Role.code, Role.name, func.count(LmsUser.id))
        .outerjoin(LmsUser, (LmsUser.role_id == Role.id) & LmsUser.is_active.is_(True))
        .where(Role.is_active.is_(True))
        .group_by(Role.id, Role.code, Role.name)
    ).all()
    return sorted(((str(c), n, int(k)) for c, n, k in rows), key=lambda r: (-r[2], r[1]))


def column_counts(db: Session, column) -> list[tuple[str, int]]:
    """(value, active people) for the values of a user column (department, location), A to Z; blanks left out."""
    value = func.trim(column)
    rows = db.execute(
        select(value, func.count(LmsUser.id))
        .join(Role, Role.id == LmsUser.role_id)
        .where(LmsUser.is_active.is_(True), Role.is_active.is_(True), column.is_not(None), value != "")
        .group_by(value)
        .order_by(value)
    )
    return [(str(v), int(n)) for v, n in rows]


def total_active_people(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(_active_people().subquery())) or 0


def search_people(db: Session, q: str | None, limit: int = PEOPLE_LIMIT):
    """(id, name, email, department, role name) of the active people whose name, e-mail or employee code contains `q`."""
    stmt = (
        select(LmsUser.id, LmsUser.name, LmsUser.email, LmsUser.department, Role.name)
        .join(Role, Role.id == LmsUser.role_id)
        .where(LmsUser.is_active.is_(True), Role.is_active.is_(True))
    )
    term = (q or "").strip()
    if term:
        like = f"%{term.lower().replace('%', '').replace('_', '')}%"
        stmt = stmt.where(or_(
            func.lower(LmsUser.name).like(like), func.lower(LmsUser.email).like(like),
            func.lower(LmsUser.employee_code).like(like),
        ))
    return db.execute(stmt.order_by(LmsUser.name, LmsUser.id).limit(limit)).all()
