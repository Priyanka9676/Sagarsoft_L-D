"""Batch use cases: create (+ enrol/notify, or park for approval), list, get, approve, reject. Commits its own work."""
from __future__ import annotations

import uuid

from fastapi import BackgroundTasks, HTTPException, Request, status
from fastapi.responses import JSONResponse

from ..models import Course, Batch
from ..core.utils import utcnow, filter_value, parse_batch_id
from ..core.enums import BatchStatus, EnrollmentStatus
from ..repositories import batches as repo, enrollments as enrollment_repo, users as user_repo
from ..repositories.scope import assigned_course
from ..schemas.common import PageParams, paged
from ..schemas.learning import BatchCreatedOut, BatchCreateIn, BatchMemberOut, BatchOut, BatchSummaryOut, RejectIn
from ..core.security import AuthContext
from . import audit, settings as settings_service
from .enrollments import create_enrollments
from .notifications import events as notification_events


def _batch_rows(ctx: AuthContext, raw_id: str, *, lock: bool = False) -> list[Batch]:
    bid = parse_batch_id(raw_id)
    rows = repo.rows_for_batch(ctx.db, ctx.tenant_id, bid, lock=lock) if bid is not None else []
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
    return rows


def _enroll_and_notify(ctx: AuthContext, background: BackgroundTasks, batch_rows: list[Batch], course: Course) -> None:
    first = batch_rows[0]
    # a member deactivated after the batch was created (and before it was approved) must not be enrolled or mailed
    active = {u.id for u in user_repo.users_by_ids(ctx.db, ctx.tenant_id, [b.user_id for b in batch_rows], active_only=True)}
    member_ids = [b.user_id for b in batch_rows if b.user_id in active]
    created = create_enrollments(ctx.db, ctx.tenant_id, first.course_id, first.batch_id, member_ids, ctx.user_id)
    notification_events.course_enrolled(
        ctx.db, background, tenant_id=ctx.tenant_id, course=course, batch=first, user_ids=created, actor_id=ctx.user_id
    )


def create_batch(
    ctx: AuthContext, request: Request, background: BackgroundTasks, body: BatchCreateIn
) -> BatchCreatedOut | JSONResponse:
    """Returns the created batch, or a 409 JSONResponse when explicit learners are already assigned to the course:
    its body is `{"detail": ..., "userIds": [...]}` (userIds at the top level, so it is not an HTTPException)."""
    db = ctx.db
    if body.end_date <= body.start_date:
        raise HTTPException(422, "endDate must be after startDate")
    if body.due_date is not None and not (body.start_date <= body.due_date <= body.end_date):
        raise HTTPException(422, "dueDate must be between startDate and endDate")
    course = assigned_course(db, ctx.tenant_id, body.course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if course.enrollment_open is False:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This course is closed for enrollment. Open it for enrollment before scheduling a batch."
        )
    repo.lock_batch_creation(db, ctx.tenant_id)  # resolution + assigned check + insert are one serialised unit
    today = utcnow().date()  # an expired assignment does not count as assigned
    skipped = 0
    user_ids = list(dict.fromkeys(body.user_ids))
    if user_ids:
        found = {u.id for u in user_repo.users_by_ids(db, ctx.tenant_id, user_ids, active_only=True)}
        if found != set(user_ids):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "One or more users were not found")
        assigned = repo.assigned_user_reasons(db, ctx.tenant_id, course.id, today, user_ids)
        if assigned:
            db.rollback()  # nothing was written; release the per-tenant advisory lock now
            return JSONResponse(
                {"detail": "One or more users are already assigned to this course", "userIds": sorted(assigned)},
                status_code=status.HTTP_409_CONFLICT,
            )
    else:
        user_ids, skipped = user_repo.resolve_batch_candidates(
            db, ctx.tenant_id, course.id, today, department=filter_value(body.department),
            location=filter_value(body.location), exclude_ids=list(dict.fromkeys(body.exclude_user_ids)),
        )
        if not user_ids:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No eligible users for the selected filters")
    name = body.name.strip()
    if repo.name_taken(db, ctx.tenant_id, course.id, name):
        raise HTTPException(status.HTTP_409_CONFLICT, "A batch with this name already exists for the course")

    needs_approval = settings_service.load(db, ctx.tenant_id).batch_approval_required
    batch_uuid = uuid.uuid4()  # generated here, once per batch, never by the database
    rows = [
        Batch(
            batch_id=batch_uuid, tenant_id=ctx.tenant_id, course_id=course.id, user_id=uid, name=name,
            start_date=body.start_date, end_date=body.end_date, due_date=body.due_date,
            status=BatchStatus.PENDING_APPROVAL if needs_approval else BatchStatus.SCHEDULED, has_approval=needs_approval,
            created_by=ctx.user_id, updated_by=ctx.user_id,
        )
        for uid in user_ids
    ]
    repo.add_all(db, rows)
    db.flush()
    if not needs_approval:
        _enroll_and_notify(ctx, background, rows, course)
    audit.record(
        db, request, action="batch_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="batch", entity_id=batch_uuid,
        details={"courseId": course.id, "members": len(rows), "skipped": skipped, "status": rows[0].status.value},
    )
    db.commit()
    return BatchCreatedOut(batch_id=batch_uuid, added_count=len(rows), skipped_count=skipped)


def list_batches(ctx: AuthContext, *, course_id: int | None, batch_status: BatchStatus | None, p: PageParams) -> dict:
    rows, total = repo.list_summaries(
        ctx.db, ctx.tenant_id, course_id=course_id, status=batch_status, limit=p.page_size, offset=p.offset
    )
    items = [
        BatchOut(
            batch_id=r.batch_id, course_id=r.course_id, course_name=r.course_name, name=r.name, start_date=r.start_date,
            end_date=r.end_date, due_date=r.due_date, status=r.status, rejection_reason=r.rejection_reason,
            member_count=r.member_count, completed_count=r.completed_count,
        ).model_dump(by_alias=True, mode="json")
        for r in rows
    ]
    return paged(items, total, p)


def get_summary(ctx: AuthContext) -> BatchSummaryOut:
    total_batches, scheduled, total_learners, approvals, pending, approved, rejected = repo.summary_counts(
        ctx.db, ctx.tenant_id
    )
    total, _, _, completed = enrollment_repo.status_counts(ctx.db, ctx.tenant_id)
    return BatchSummaryOut(
        total_batches=total_batches, total_scheduled=scheduled, total_learners=total_learners,
        completion_rate=round(100 * completed / total, 2) if total else 0.0,
        total_approvals=approvals, total_pending=pending, total_approved=approved, total_rejected=rejected,
    )


def get_batch(ctx: AuthContext, raw_id: str) -> dict:
    rows = _batch_rows(ctx, raw_id)
    first = rows[0]
    members = repo.members(ctx.db, ctx.tenant_id, first.batch_id)
    return {
        "batch_id": first.batch_id, "course_id": first.course_id,
        "course_name": repo.course_name(ctx.db, first.course_id) or "", "name": first.name,
        "start_date": first.start_date, "end_date": first.end_date, "due_date": first.due_date, "status": first.status,
        "rejection_reason": first.rejection_reason, "member_count": len(rows),
        "completed_count": sum(1 for _, st in members if st == EnrollmentStatus.COMPLETED),
        "members": [
            BatchMemberOut(
                user_id=u.id, name=u.name, employee_code=u.employee_code, department=u.department, location=u.location,
                enrollment_status=st,
            )
            for u, st in members
        ],
    }


def approve_batch(ctx: AuthContext, request: Request, background: BackgroundTasks, raw_id: str) -> None:
    db = ctx.db
    rows = _batch_rows(ctx, raw_id, lock=True)
    if rows[0].status != BatchStatus.PENDING_APPROVAL:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a batch pending approval can be approved")
    course = assigned_course(db, ctx.tenant_id, rows[0].course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    now = utcnow()
    for r in rows:  # all rows of the batch change together, in this one transaction
        r.status, r.approved_by, r.approved_at, r.rejection_reason, r.updated_by = BatchStatus.SCHEDULED, ctx.user_id, now, None, ctx.user_id
    db.flush()
    _enroll_and_notify(ctx, background, rows, course)
    audit.record(
        db, request, action="batch_approved", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="batch", entity_id=rows[0].batch_id, details={"members": len(rows)},
    )
    db.commit()


def reject_batch(ctx: AuthContext, request: Request, raw_id: str, body: RejectIn) -> None:
    db = ctx.db
    rows = _batch_rows(ctx, raw_id, lock=True)
    if rows[0].status != BatchStatus.PENDING_APPROVAL:
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a batch pending approval can be rejected")
    now = utcnow()
    for r in rows:
        r.status, r.approved_by, r.approved_at, r.rejection_reason, r.updated_by = (
            BatchStatus.REJECTED, ctx.user_id, now, body.reason.strip(), ctx.user_id,
        )
    audit.record(
        db, request, action="batch_rejected", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="batch", entity_id=rows[0].batch_id, details={"members": len(rows)},
    )
    db.commit()
