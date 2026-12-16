"""/lms/course-approvals: the Approvals page. Deciding needs course.approve; authors (content.view) see their own
requests, send a draft or rejected course, and withdraw a pending one."""
from fastapi import APIRouter, Depends, Query, Request, status

from ..core.enums import CourseApprovalStatus
from ..core.security import COURSE_APPROVE, AuthContext, require_any_privilege, require_privilege
from ..schemas.common import PageParams
from ..schemas.learning import RejectIn
from ..services import course_approvals as service

router = APIRouter(prefix="/course-approvals", tags=["LMS Course Approvals"])


@router.get("")
def list_course_approvals(
    approval_status: CourseApprovalStatus | None = Query(None, alias="status"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_any_privilege(COURSE_APPROVE, "content.view")),
):
    """The courses that needed approval, pending first, with `counts` per status."""
    return service.list_approvals(ctx, approval_status=approval_status, p=p)


@router.post("/{course_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
def approve(course_id: int, request: Request, ctx: AuthContext = Depends(require_privilege(COURSE_APPROVE))):
    service.approve(ctx, request, course_id)


@router.post("/{course_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
def reject(course_id: int, body: RejectIn, request: Request, ctx: AuthContext = Depends(require_privilege(COURSE_APPROVE))):
    service.reject(ctx, request, course_id, body)


@router.post("/{course_id}/submit", status_code=status.HTTP_204_NO_CONTENT)
def submit(course_id: int, request: Request, ctx: AuthContext = Depends(require_privilege("content.view"))):
    service.submit(ctx, request, course_id)


@router.post("/{course_id}/withdraw", status_code=status.HTTP_204_NO_CONTENT)
def withdraw(course_id: int, request: Request, ctx: AuthContext = Depends(require_privilege("content.view"))):
    service.withdraw(ctx, request, course_id)
