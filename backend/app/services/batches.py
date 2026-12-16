"""Batch use cases: create (+ enrol/notify, or park for approval), list, get, approve, reject. Commits its own work."""
from __future__ import annotations

import uuid

from fastapi import BackgroundTasks, HTTPException, Request, status
from fastapi.responses import JSONResponse

from ..models import Course, Batch, LmsUser
from ..core.utils import utcnow, filter_value, parse_batch_id
from ..core.enums import BatchStatus, EnrollmentStatus
from ..repositories import batches as repo, enrollments as enrollment_repo, users as user_repo
from ..repositories.scope import find_course
from ..schemas.common import PageParams, paged
from ..schemas.learning import (
    BatchCreatedOut, BatchCreateIn, BatchesCreatedOut, BatchesCreateIn, BatchFieldsIn, BatchMemberOut, BatchOut,
    BatchSummaryOut, CourseBatchOut, RejectIn,
)
from ..core.security import AuthContext
from . import audience, audit, enrollment_requests, settings as settings_service
from .enrollments import create_enrollments
from ..notifications.services import events as notification_events


def _batch_rows(ctx: AuthContext, raw_id: str, *, lock: bool = False) -> list[Batch]:
    bid = parse_batch_id(raw_id)
    rows = repo.rows_for_batch(ctx.db, bid, lock=lock) if bid is not None else []
    if not rows:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
    return rows


def _enroll_and_notify(ctx: AuthContext, background: BackgroundTasks, batch_rows: list[Batch], course: Course) -> None:
    first = batch_rows[0]
    # a member deactivated after the batch was created (and before it was approved) must not be enrolled or mailed
    active = {u.id for u in user_repo.users_by_ids(ctx.db, [b.user_id for b in batch_rows], active_only=True)}
    member_ids = [b.user_id for b in batch_rows if b.user_id in active]
    created = create_enrollments(ctx.db, first.course_id, first.batch_id, member_ids, ctx.user_id)
    notification_events.course_enrolled(
        ctx.db, background, course=course, batch=first, user_ids=created, actor_id=ctx.user_id
    )


def _check_dates(body: BatchFieldsIn) -> None:
    if body.end_date <= body.start_date:
        raise HTTPException(422, "endDate must be after startDate")
    if body.due_date is not None and not (body.start_date <= body.due_date <= body.end_date):
        raise HTTPException(422, "dueDate must be between startDate and endDate")
    if body.end_date < utcnow().date():  # everyone in it would be enrolled into an already expired course
        raise HTTPException(422, "endDate cannot be in the past")


def _open_course(ctx: AuthContext, course_id: int) -> Course:
    course = find_course(ctx.db, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if course.enrollment_open is False:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This course is closed for enrollment. Open it for enrollment before scheduling a batch."
        )
    return course


def _picked_users(ctx: AuthContext, user_ids: list[int]) -> list[LmsUser]:
    users = user_repo.users_by_ids(ctx.db, user_ids, active_only=True)
    if {u.id for u in users} != set(user_ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "One or more users were not found")
    return users


def _require_eligible(ctx: AuthContext, course: Course, users: list[LmsUser]) -> None:
    # someone who asked for the course may be put in it even when it is not aimed at their band and grade
    asked = enrollment_requests.requested_user_ids(ctx, course.id, [u.id for u in users])
    audience.require_in_audience(ctx.db, course, [u for u in users if u.id not in asked])


def _resolve_from_filters(ctx: AuthContext, course: Course, body: BatchFieldsIn) -> tuple[list[int], int]:
    """(eligible user ids, number of already-assigned ones skipped) for the location/department/chart filters."""
    return user_repo.resolve_batch_candidates(
        ctx.db, course.id, utcnow().date(), department=filter_value(body.department),
        location=filter_value(body.location), exclude_ids=list(dict.fromkeys(body.exclude_user_ids)),
        designations=audience.designations_for(ctx.db, course, body.band, body.grade, filter_value(body.org)),
    )


def _require_free_name(ctx: AuthContext, course: Course, name: str) -> None:
    if repo.name_taken(ctx.db, course.id, name):
        raise HTTPException(status.HTTP_409_CONFLICT, "A batch with this name already exists for the course")


def _add_batch(
    ctx: AuthContext, request: Request, background: BackgroundTasks, body: BatchFieldsIn, course: Course,
    user_ids: list[int], skipped: int,
) -> BatchCreatedOut:
    """Writes one course's batch (and enrols, unless it waits for approval). The caller commits."""
    db = ctx.db
    needs_approval = settings_service.load(db).batch_approval_required
    batch_uuid = uuid.uuid4()  # generated here, once per batch, never by the database
    rows = [
        Batch(
            batch_id=batch_uuid, course_id=course.id, user_id=uid, name=body.name.strip(),
            start_date=body.start_date, end_date=body.end_date, due_date=body.due_date,
            status=BatchStatus.PENDING_APPROVAL if needs_approval else BatchStatus.SCHEDULED, has_approval=needs_approval,
            created_by=ctx.user_id, modified_by=ctx.user_id,
        )
        for uid in user_ids
    ]
    repo.add_all(db, rows)
    enrollment_requests.mark_scheduled(ctx, course.id, user_ids, batch_uuid)
    db.flush()
    if not needs_approval:
        _enroll_and_notify(ctx, background, rows, course)
    audit.record(
        db, request, action="batch_created", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="batch", entity_id=batch_uuid,
        details={"courseId": course.id, "members": len(rows), "skipped": skipped, "status": rows[0].status.value},
    )
    return BatchCreatedOut(batch_id=batch_uuid, added_count=len(rows), skipped_count=skipped)


def create_batch(
    ctx: AuthContext, request: Request, background: BackgroundTasks, body: BatchCreateIn
) -> BatchCreatedOut | JSONResponse:
    """Returns the created batch, or a 409 JSONResponse when explicit learners are already assigned to the course:
    its body is `{"detail": ..., "userIds": [...]}` (userIds at the top level, so it is not an HTTPException)."""
    db = ctx.db
    _check_dates(body)
    course = _open_course(ctx, body.course_id)
    repo.lock_batch_creation(db)  # resolution + assigned check + insert are one serialised unit
    skipped = 0
    user_ids = list(dict.fromkeys(body.user_ids))
    if user_ids:
        users = _picked_users(ctx, user_ids)
        # an expired assignment does not count as assigned
        assigned = repo.assigned_user_reasons(db, course.id, utcnow().date(), user_ids)
        if assigned:
            db.rollback()  # nothing was written; release the advisory lock now
            return JSONResponse(
                {"detail": "One or more users are already assigned to this course", "userIds": sorted(assigned)},
                status_code=status.HTTP_409_CONFLICT,
            )
        _require_eligible(ctx, course, users)
    else:
        user_ids, skipped = _resolve_from_filters(ctx, course, body)
        if not user_ids:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No eligible users for the selected filters")
    _require_free_name(ctx, course, body.name.strip())
    created = _add_batch(ctx, request, background, body, course, user_ids, skipped)
    db.commit()
    return created


def create_batches(
    ctx: AuthContext, request: Request, background: BackgroundTasks, body: BatchesCreateIn
) -> BatchesCreatedOut:
    """One batch per course, all or nothing. A picked learner who already has one of the courses is left out of that
    course only, and a course with nobody left gets no batch."""
    db = ctx.db
    _check_dates(body)
    courses = [_open_course(ctx, course_id) for course_id in dict.fromkeys(body.course_ids)]
    repo.lock_batch_creation(db)
    picked = list(dict.fromkeys(body.user_ids))
    users = _picked_users(ctx, picked) if picked else []
    # every course is checked before anything is written
    plan: list[tuple[Course, list[int], int]] = []
    nobody: list[str] = []
    for course in courses:
        if picked:
            assigned = repo.assigned_user_reasons(db, course.id, utcnow().date(), picked)
            user_ids, skipped = [uid for uid in picked if uid not in assigned], len(assigned)
            _require_eligible(ctx, course, [u for u in users if u.id not in assigned])
        else:
            user_ids, skipped = _resolve_from_filters(ctx, course, body)
        if not user_ids:
            nobody.append(course.name)
            continue
        _require_free_name(ctx, course, body.name.strip())
        plan.append((course, user_ids, skipped))
    if not plan:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "No eligible users for any of the selected courses")
    batches = [
        CourseBatchOut(
            course_id=course.id, course_name=course.name,
            **_add_batch(ctx, request, background, body, course, user_ids, skipped).model_dump(),
        )
        for course, user_ids, skipped in plan
    ]
    db.commit()
    return BatchesCreatedOut(
        batches=batches, added_count=sum(b.added_count for b in batches),
        skipped_count=sum(b.skipped_count for b in batches), skipped_courses=nobody,
    )


def list_batches(ctx: AuthContext, *, course_id: int | None, batch_status: BatchStatus | None, p: PageParams) -> dict:
    rows, total = repo.list_summaries(
        ctx.db, course_id=course_id, status=batch_status, limit=p.page_size, offset=p.offset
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
        ctx.db
    )
    total, _, _, completed = enrollment_repo.status_counts(ctx.db)
    return BatchSummaryOut(
        total_batches=total_batches, total_scheduled=scheduled, total_learners=total_learners,
        completion_rate=round(100 * completed / total, 2) if total else 0.0,
        total_approvals=approvals, total_pending=pending, total_approved=approved, total_rejected=rejected,
    )


def get_batch(ctx: AuthContext, raw_id: str) -> dict:
    rows = _batch_rows(ctx, raw_id)
    first = rows[0]
    members = repo.members(ctx.db, first.batch_id)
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
    course = find_course(db, rows[0].course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    now = utcnow()
    for r in rows:  # all rows of the batch change together, in this one transaction
        r.status, r.approved_by, r.approved_at, r.rejection_reason, r.modified_by = BatchStatus.SCHEDULED, ctx.user_id, now, None, ctx.user_id
    db.flush()
    _enroll_and_notify(ctx, background, rows, course)
    audit.record(
        db, request, action="batch_approved", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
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
        r.status, r.approved_by, r.approved_at, r.rejection_reason, r.modified_by = (
            BatchStatus.REJECTED, ctx.user_id, now, body.reason.strip(), ctx.user_id,
        )
    enrollment_requests.reopen(ctx, rows[0].batch_id)
    audit.record(
        db, request, action="batch_rejected", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="batch", entity_id=rows[0].batch_id, details={"members": len(rows)},
    )
    db.commit()
