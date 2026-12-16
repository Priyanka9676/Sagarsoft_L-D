"""Requests to be enrolled: an employee asks, their manager decides, an admin puts them in a batch.

Someone without a manager who can decide goes straight to the admin. Whoever has `batch.manage` sees every request and
may decide any of them; anyone else decides only the requests of their direct reports. A batch that is created for the
employee closes the request (services/batches.py), and a rejected batch opens it again."""
from __future__ import annotations

from fastapi import HTTPException, Request, status
from sqlalchemy.exc import IntegrityError

from ..core.enums import RequestStatus
from ..core.security import REQUEST_APPROVE, AuthContext, effective_privileges
from ..core.utils import utcnow
from ..models import EnrollmentRequest, LmsUser
from ..repositories import batches as batch_repo, enrollment_requests as repo
from ..repositories.scope import find_course, find_user
from ..schemas.common import PageParams, paged
from ..schemas.learning import EnrollmentRequestIn, EnrollmentRequestOut, RejectIn
from . import audit

BATCH_MANAGE = "batch.manage"
NOT_FOUND = "Request not found"


def _conflict(message: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, message)


def _can_decide_for_team(ctx: AuthContext, manager: LmsUser | None) -> bool:
    return manager is not None and REQUEST_APPROVE in effective_privileges(ctx.db, manager.role_id)


def _record(ctx: AuthContext, request: Request, action: str, row: EnrollmentRequest) -> None:
    audit.record(
        ctx.db, request, action=action, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="enrollment_request", entity_id=row.id, details={"courseId": row.course_id, "userId": row.user_id},
    )
    ctx.db.commit()


def create(ctx: AuthContext, request: Request, body: EnrollmentRequestIn) -> dict:
    db = ctx.db
    course = find_course(db, body.course_id)  # only an Active (approved, published) course
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if course.enrollment_open is False:
        raise _conflict("This course is closed for enrollment")
    if batch_repo.assigned_user_reasons(db, course.id, utcnow().date(), [ctx.user_id]):
        raise _conflict("You are already assigned to this course")
    if repo.open_request(db, ctx.user_id, course.id) is not None:
        raise _conflict("You have already asked for this course")
    manager_id = ctx.user.manager_user_id
    manager = find_user(db, manager_id, active_only=True) if manager_id and manager_id != ctx.user_id else None
    row = EnrollmentRequest(
        user_id=ctx.user_id, course_id=course.id, note=(body.note or "").strip() or None,
        status=RequestStatus.WAITING_MANAGER if _can_decide_for_team(ctx, manager) else RequestStatus.WAITING_BATCH,
    )
    repo.add(db, row)
    try:
        db.flush()  # the audit entry needs the new id
    except IntegrityError:  # two clicks at once: the unique index keeps one open request
        db.rollback()
        raise _conflict("You have already asked for this course")
    _record(ctx, request, "enrollment_requested", row)
    return {"id": row.id, "status": row.status}


def _locked(ctx: AuthContext, request_id: int) -> EnrollmentRequest:
    """The request, locked. 404 for anyone who is neither the asker's manager nor an admin, and for one's own."""
    row = repo.locked(ctx.db, request_id)
    if row is None or row.user_id == ctx.user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    if not ctx.has(BATCH_MANAGE):
        asker = find_user(ctx.db, row.user_id)
        if asker is None or asker.manager_user_id != ctx.user_id or not ctx.has(REQUEST_APPROVE):
            raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    return row


def _decide(ctx: AuthContext, row: EnrollmentRequest, decision: RequestStatus, reason: str | None) -> None:
    row.status, row.rejection_reason = decision, reason
    row.decided_by, row.decided_at = ctx.user_id, utcnow()


def approve(ctx: AuthContext, request: Request, request_id: int) -> None:
    row = _locked(ctx, request_id)
    if row.status != RequestStatus.WAITING_MANAGER:
        raise _conflict("Only a request waiting for the manager can be approved")
    _decide(ctx, row, RequestStatus.WAITING_BATCH, None)
    _record(ctx, request, "enrollment_request_approved", row)


def reject(ctx: AuthContext, request: Request, request_id: int, body: RejectIn) -> None:
    row = _locked(ctx, request_id)
    # once approved, only an admin can still turn it down (no seat, course withdrawn)
    allowed = repo.OPEN if ctx.has(BATCH_MANAGE) else (RequestStatus.WAITING_MANAGER,)
    if row.status not in allowed:
        raise _conflict("This request can no longer be rejected")
    _decide(ctx, row, RequestStatus.REJECTED, body.reason)
    _record(ctx, request, "enrollment_request_rejected", row)


def cancel(ctx: AuthContext, request: Request, request_id: int) -> None:
    row = repo.locked(ctx.db, request_id)
    if row is None or row.user_id != ctx.user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, NOT_FOUND)
    if row.status not in repo.OPEN:
        raise _conflict("This request can no longer be cancelled")
    row.status = RequestStatus.CANCELLED
    _record(ctx, request, "enrollment_request_cancelled", row)


def list_requests(ctx: AuthContext, *, request_status: RequestStatus | None, course_id: int | None, p: PageParams) -> dict:
    manager_id = None if ctx.has(BATCH_MANAGE) else ctx.user_id
    rows, total = repo.list_rows(
        ctx.db, status=request_status, manager_id=manager_id, course_id=course_id, limit=p.page_size, offset=p.offset
    )
    items = []
    for row, user, course, manager_name, band, grade, org, band_id, grade_id in rows:
        cells = course.audience_cells or []
        matches = None
        if course.audience_org is not None or cells:
            matches = (
                org is not None and course.audience_org in (None, org) and (not cells or f"{band_id}:{grade_id}" in cells)
            )
        others = row.user_id != ctx.user_id
        items.append(EnrollmentRequestOut(
            id=row.id, user_id=user.id, employee_name=user.name, employee_code=user.employee_code,
            department=user.department, designation=user.designation, band=band, grade=grade, matches_course=matches,
            course_id=course.id, course_code=course.code, course_name=course.name, status=row.status, note=row.note,
            rejection_reason=row.rejection_reason, manager_name=manager_name, requested_at=row.created_at,
            decided_at=row.decided_at,
            can_approve=others and row.status == RequestStatus.WAITING_MANAGER,
            can_reject=others and (
                row.status == RequestStatus.WAITING_MANAGER
                or (row.status == RequestStatus.WAITING_BATCH and ctx.has(BATCH_MANAGE))
            ),
        ).model_dump(by_alias=True, mode="json"))
    counts = repo.status_counts(ctx.db, manager_id=manager_id, course_id=course_id)
    return {**paged(items, total, p), "counts": {s.value: counts.get(s, 0) for s in RequestStatus}}


# ------------------------------------------------------------------------------------------------ what batches call
def requested_user_ids(ctx: AuthContext, course_id: int, user_ids) -> set[int]:
    """Those of `user_ids` who asked for the course themselves and are still waiting."""
    return {r.user_id for r in repo.open_of_users(ctx.db, course_id, user_ids)}


def mark_scheduled(ctx: AuthContext, course_id: int, user_ids, batch_id) -> None:
    """The batch being created closes the open requests of its members. No commit."""
    for row in repo.open_of_users(ctx.db, course_id, user_ids):
        row.status, row.batch_id = RequestStatus.SCHEDULED, batch_id


def reopen(ctx: AuthContext, batch_id) -> None:
    """A rejected batch: its requests wait for a batch again. No commit."""
    for row in repo.of_batch(ctx.db, batch_id):
        if repo.open_request(ctx.db, row.user_id, row.course_id) is None:
            row.status, row.batch_id = RequestStatus.WAITING_BATCH, None
