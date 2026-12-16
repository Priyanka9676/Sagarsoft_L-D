"""/lms/enrollment-requests: asking to be enrolled, and deciding those requests."""
from fastapi import APIRouter, Depends, Query, Request, status

from ..core.enums import RequestStatus
from ..core.security import REQUEST_APPROVE, REQUEST_CREATE, AuthContext, require_any_privilege, require_privilege
from ..schemas.common import PageParams
from ..schemas.learning import EnrollmentRequestCreatedOut, EnrollmentRequestIn, RejectIn
from ..services import enrollment_requests as service

router = APIRouter(prefix="/enrollment-requests", tags=["LMS Enrollment Requests"])
_DECIDERS = (REQUEST_APPROVE, "batch.manage")


@router.post("", status_code=status.HTTP_201_CREATED, response_model=EnrollmentRequestCreatedOut)
def create_request(body: EnrollmentRequestIn, request: Request, ctx: AuthContext = Depends(require_privilege(REQUEST_CREATE))):
    return service.create(ctx, request, body)


@router.get("")
def list_requests(
    request_status: RequestStatus | None = Query(None, alias="status"),
    course_id: int | None = Query(None, alias="courseId"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_any_privilege(*_DECIDERS)),
):
    """Every request (batch.manage) or those of the caller's direct reports, open ones first, with `counts` per status."""
    return service.list_requests(ctx, request_status=request_status, course_id=course_id, p=p)


@router.post("/{request_id}/approve", status_code=status.HTTP_204_NO_CONTENT)
def approve(request_id: int, request: Request, ctx: AuthContext = Depends(require_any_privilege(*_DECIDERS))):
    service.approve(ctx, request, request_id)


@router.post("/{request_id}/reject", status_code=status.HTTP_204_NO_CONTENT)
def reject(request_id: int, body: RejectIn, request: Request, ctx: AuthContext = Depends(require_any_privilege(*_DECIDERS))):
    service.reject(ctx, request, request_id, body)


@router.post("/{request_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel(request_id: int, request: Request, ctx: AuthContext = Depends(require_privilege(REQUEST_CREATE))):
    service.cancel(ctx, request, request_id)
