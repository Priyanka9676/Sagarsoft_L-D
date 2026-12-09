"""Enrolments: admin list/get, owner get. Quiz attempts are not limited, so there is nothing to grant."""
from fastapi import APIRouter, Depends, Query

from ..core.enums import EnrollmentStatus
from ..schemas.common import PageParams
from ..schemas.learning import EnrollmentOut, EnrollmentSummaryOut
from ..core.security import AuthContext, current_user, require_privilege
from ..services import enrollments as service

router = APIRouter(prefix="/enrollments", tags=["LMS Enrollments"])


@router.get("")
def list_enrollments(
    course_id: int | None = Query(None, alias="courseId"),
    batch_id: str | None = Query(None, alias="batchId"),
    user_id: int | None = Query(None, alias="userId"),
    enrollment_status: EnrollmentStatus | None = Query(None, alias="status"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("enrollment.manage")),
):
    return service.list_enrollments(
        ctx, course_id=course_id, batch_id=batch_id, user_id=user_id, enrollment_status=enrollment_status, p=p
    )


@router.get("/summary", response_model=EnrollmentSummaryOut)
def enrollments_summary(ctx: AuthContext = Depends(require_privilege("enrollment.manage"))):
    return service.get_summary(ctx)


@router.get("/{enrollment_id}", response_model=EnrollmentOut)
def get_enrollment(enrollment_id: int, ctx: AuthContext = Depends(current_user)):
    return service.get_enrollment(ctx, enrollment_id)
