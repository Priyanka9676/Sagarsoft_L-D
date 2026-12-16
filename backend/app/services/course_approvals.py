"""Course approval: draft -> pending -> approved or rejected. Sending a course (again), withdrawing it, deciding it,
and the list behind the Approvals page.

Someone with `course.approve` sees every request; anyone else sees the courses they asked for themselves."""
from __future__ import annotations

from fastapi import HTTPException, Request, status

from ..core.enums import CourseApprovalStatus
from ..core.security import COURSE_APPROVE, AuthContext
from ..core.utils import utcnow
from ..models import Course
from ..repositories import course_approvals as repo
from ..schemas.common import PageParams, paged
from ..schemas.learning import CourseApprovalOut, RejectIn
from . import audit


def _own(ctx: AuthContext) -> int | None:
    return None if ctx.has(COURSE_APPROVE) else ctx.user_id


def list_approvals(ctx: AuthContext, *, approval_status: CourseApprovalStatus | None, p: PageParams) -> dict:
    created_by = _own(ctx)
    rows, total = repo.list_rows(ctx.db, status=approval_status, created_by=created_by, limit=p.page_size, offset=p.offset)
    items = [
        CourseApprovalOut.model_validate(r, from_attributes=True).model_dump(by_alias=True, mode="json") for r in rows
    ]
    counts = repo.status_counts(ctx.db, created_by=created_by)
    listed = [s for s in CourseApprovalStatus if s != CourseApprovalStatus.DRAFT]  # a draft is not a request yet
    return {**paged(items, total, p), "counts": {s.value: counts.get(s, 0) for s in listed}}


def _course_in(ctx: AuthContext, course_id: int, wanted: tuple[CourseApprovalStatus, ...], message: str) -> Course:
    course = repo.locked_course(ctx.db, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    if course.approval_status not in wanted:
        raise HTTPException(status.HTTP_409_CONFLICT, message)
    return course


def _require_complete(ctx: AuthContext, course: Course) -> None:
    """Only a finished course is reviewed: at least one active module and one quiz question."""
    missing = []
    if not repo.has_active_module(ctx.db, course.id):
        missing.append("a module")
    if not repo.has_question(ctx.db, course.id):
        missing.append("a quiz question")
    if missing:
        raise HTTPException(status.HTTP_409_CONFLICT, f"This course needs {' and '.join(missing)} first")


def _finish(ctx: AuthContext, request: Request, action: str, course: Course, **details) -> None:
    audit.record(
        ctx.db, request, action=action, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="course", entity_id=course.id, details={"code": course.code, "name": course.name, **details},
    )
    ctx.db.commit()


def _decide(ctx: AuthContext, course: Course, decision: CourseApprovalStatus, reason: str | None) -> None:
    course.approval_status = decision
    course.rejection_reason = reason
    course.approved_by, course.approved_at = ctx.user_id, utcnow()


def approve(ctx: AuthContext, request: Request, course_id: int) -> None:
    """Publishes the course: Active from now on."""
    course = _course_in(ctx, course_id, (CourseApprovalStatus.PENDING,), "Only a course pending approval can be approved")
    _require_complete(ctx, course)
    _decide(ctx, course, CourseApprovalStatus.APPROVED, None)
    course.is_active = True
    course.published_at = course.published_at or utcnow()
    _finish(ctx, request, "course_approved", course)


def reject(ctx: AuthContext, request: Request, course_id: int, body: RejectIn) -> None:
    course = _course_in(ctx, course_id, (CourseApprovalStatus.PENDING,), "Only a course pending approval can be rejected")
    _decide(ctx, course, CourseApprovalStatus.REJECTED, body.reason)
    _finish(ctx, request, "course_rejected", course, reason=body.reason)


def submit(ctx: AuthContext, request: Request, course_id: int) -> None:
    """Sends a draft, or a rejected course its author has corrected, for approval."""
    course = _course_in(
        ctx, course_id, (CourseApprovalStatus.DRAFT, CourseApprovalStatus.REJECTED),
        "Only a draft or rejected course can be sent for approval",
    )
    _require_complete(ctx, course)
    course.approval_status = CourseApprovalStatus.PENDING
    course.rejection_reason = None
    course.approved_by = course.approved_at = None
    course.approval_requested_at = utcnow()
    _finish(ctx, request, "course_submitted", course)


def withdraw(ctx: AuthContext, request: Request, course_id: int) -> None:
    """Takes a pending course back to draft, so its author can change it."""
    course = _course_in(ctx, course_id, (CourseApprovalStatus.PENDING,), "Only a course pending approval can be withdrawn")
    course.approval_status = CourseApprovalStatus.DRAFT
    course.approval_requested_at = None
    _finish(ctx, request, "course_withdrawn", course)
