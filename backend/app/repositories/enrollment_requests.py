"""enrollment_requests queries."""
from __future__ import annotations

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session, aliased, lazyload

from ..core.enums import RequestStatus
from ..models import Band, Course, EnrollmentRequest, Grade, JobTitle, LmsUser

OPEN = (RequestStatus.WAITING_MANAGER, RequestStatus.WAITING_BATCH)


def add(db: Session, row: EnrollmentRequest) -> None:
    db.add(row)


def locked(db: Session, request_id: int) -> EnrollmentRequest | None:
    return db.scalar(select(EnrollmentRequest).where(EnrollmentRequest.id == request_id).with_for_update())


def open_request(db: Session, user_id: int, course_id: int) -> EnrollmentRequest | None:
    return db.scalar(select(EnrollmentRequest).where(
        EnrollmentRequest.user_id == user_id, EnrollmentRequest.course_id == course_id, EnrollmentRequest.status.in_(OPEN),
    ))


def open_of_users(db: Session, course_id: int, user_ids) -> list[EnrollmentRequest]:
    ids = list(user_ids)
    if not ids:
        return []
    return list(db.scalars(select(EnrollmentRequest).where(
        EnrollmentRequest.course_id == course_id, EnrollmentRequest.user_id.in_(ids), EnrollmentRequest.status.in_(OPEN),
    )))


def of_batch(db: Session, batch_id) -> list[EnrollmentRequest]:
    return list(db.scalars(select(EnrollmentRequest).where(
        EnrollmentRequest.batch_id == batch_id, EnrollmentRequest.status == RequestStatus.SCHEDULED,
    )))


def _scoped(stmt, *, manager_id: int | None, course_id: int | None):
    """`manager_id` limits to the requests of that person's direct reports."""
    if manager_id is not None:
        stmt = stmt.where(LmsUser.manager_user_id == manager_id)
    if course_id is not None:
        stmt = stmt.where(EnrollmentRequest.course_id == course_id)
    return stmt


def list_rows(
    db: Session, *, status: RequestStatus | None, manager_id: int | None, course_id: int | None, limit: int, offset: int,
) -> tuple[list[tuple], int]:
    """(request, employee, course, manager name, band name, grade name, job title org, band id, grade id) rows, the open
    ones first, oldest first within them."""
    manager = aliased(LmsUser)
    base = _scoped(
        select(EnrollmentRequest, LmsUser, Course, manager.name, Band.name, Grade.name, JobTitle.org, JobTitle.band_id, JobTitle.grade_id)
        .join(LmsUser, LmsUser.id == EnrollmentRequest.user_id)
        .join(Course, Course.id == EnrollmentRequest.course_id)
        .outerjoin(manager, manager.id == LmsUser.manager_user_id)
        .outerjoin(JobTitle, (func.lower(JobTitle.name) == func.lower(func.trim(LmsUser.designation))) & JobTitle.is_active.is_(True))
        .outerjoin(Band, Band.id == JobTitle.band_id)
        .outerjoin(Grade, Grade.id == JobTitle.grade_id),
        manager_id=manager_id, course_id=course_id,
    )
    if status is not None:
        base = base.where(EnrollmentRequest.status == status)
    total = db.scalar(select(func.count()).select_from(base.with_only_columns(EnrollmentRequest.id).subquery())) or 0
    rank = case(
        (EnrollmentRequest.status == RequestStatus.WAITING_MANAGER, 0),
        (EnrollmentRequest.status == RequestStatus.WAITING_BATCH, 1),
        else_=2,
    )
    stmt = (
        base.options(lazyload(Course.scorm), lazyload(Course.template))
        .order_by(rank, EnrollmentRequest.id).limit(limit).offset(offset)
    )
    return [tuple(r) for r in db.execute(stmt).all()], int(total)


def status_counts(db: Session, *, manager_id: int | None, course_id: int | None) -> dict[RequestStatus, int]:
    stmt = _scoped(
        select(EnrollmentRequest.status, func.count(EnrollmentRequest.id)).join(LmsUser, LmsUser.id == EnrollmentRequest.user_id),
        manager_id=manager_id, course_id=course_id,
    ).group_by(EnrollmentRequest.status)
    return {s: n for s, n in db.execute(stmt).all()}
