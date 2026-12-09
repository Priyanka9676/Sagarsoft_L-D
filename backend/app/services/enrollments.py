"""Enrolment use cases: create (idempotent, race-safe; used by batches), list, get (admin or owner).

Granting an extra quiz attempt is disabled: quiz attempts are no longer limited."""
from __future__ import annotations

import uuid
from datetime import date

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from ..core.utils import utcnow
from ..core.enums import EnrollmentStatus
from ..repositories import enrollments as repo
from ..repositories.scope import can_review, is_expired
from ..schemas.common import PageParams, paged
from ..schemas.learning import EnrollmentOut, EnrollmentSummaryOut
from ..core.security import AuthContext
from .batch_filter import batch_filter_id


def create_enrollments(
    db: Session, tenant_id: int, course_id: int, batch_id: uuid.UUID | None, user_ids: list[int], actor_id: int | None
) -> list[int]:
    """New enrolment for every user without one in THIS batch (ON CONFLICT DO NOTHING). Returns the user ids that got a
    NEW enrolment; learners who already had an active one in the batch are left untouched (so retries and repeated
    approvals are idempotent). A learner's enrolments of earlier batches (expired assignments) are history: the same
    course in a new batch gets its own enrolment, with its own progress, quiz attempts and certificate."""
    if not user_ids:
        return []
    created = repo.insert_new(db, tenant_id, course_id, batch_id, user_ids, actor_id, utcnow())
    # an enrolment of this batch that was deactivated earlier is brought back, as a fresh assignment: it must not
    # keep the old completion (status / progress) or the learner would see the course as already done
    for e in repo.inactive_for_users(db, tenant_id, course_id, batch_id, user_ids):
        e.is_active, e.updated_by = True, actor_id
        e.status, e.progress_pct, e.started_at, e.completed_at = EnrollmentStatus.ENROLLED, 0, None, None
        created.append(e.user_id)
    return created


def _out(row, today: date) -> dict:
    e = row[0]
    return EnrollmentOut(
        id=e.id, user_id=e.user_id, employee_name=row[1], employee_code=row[2], course_id=e.course_id, course_name=row.course_name,
        batch_id=e.batch_id, batch_name=row.batch_name, status=e.status, progress_pct=e.progress_pct,
        is_expired=is_expired(e.status, row.end_date, today), can_review=can_review(e.status, row.end_date, today),
        end_date=row.end_date, due_date=row.due_date,
        started_at=e.started_at, completed_at=e.completed_at, certificate_id=row.certificate_id,
        assessment_required=bool(row.pass_score),
    ).model_dump(by_alias=True, mode="json")


def list_enrollments(
    ctx: AuthContext, *, course_id: int | None, batch_id: str | None, user_id: int | None,
    enrollment_status: EnrollmentStatus | None, p: PageParams,
) -> dict:
    bid = batch_filter_id(batch_id)
    rows, total = repo.list_rows(
        ctx.db, ctx.tenant_id, course_id=course_id, batch_id=bid, user_id=user_id, status=enrollment_status,
        limit=p.page_size, offset=p.offset,
    )
    today = utcnow().date()
    return paged([_out(r, today) for r in rows], total, p)


def get_summary(ctx: AuthContext) -> EnrollmentSummaryOut:
    total, enrolled, in_progress, completed = repo.status_counts(ctx.db, ctx.tenant_id)
    return EnrollmentSummaryOut(
        total_enrollments=total, total_enrolled=enrolled, total_in_progress=in_progress, total_completed=completed
    )


def get_enrollment(ctx: AuthContext, enrollment_id: int) -> dict:
    """Admin / HR (any enrolment of the tenant) or the owner. Anyone else gets 404."""
    owner = None if ctx.has("enrollment.manage") else ctx.user_id
    row = repo.get_row(ctx.db, ctx.tenant_id, enrollment_id, owner_user_id=owner)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Enrollment not found")
    return _out(row, utcnow().date())
