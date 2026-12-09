"""GET /lms/batch-approvals: the Approvals tab. Seeing it needs batch.manage; deciding a batch (approve / reject) stays on
batch.approve, in routers/batches.py."""
from fastapi import APIRouter, Depends, Query

from ..core.enums import BatchStatus
from ..schemas.common import PageParams
from ..core.security import AuthContext, require_privilege
from ..services import batch_approvals as service

router = APIRouter(prefix="/batch-approvals", tags=["LMS Batch Approvals"])


@router.get("")
def list_batch_approvals(
    course_id: int | None = Query(None, alias="courseId"),
    batch_status: BatchStatus | None = Query(None, alias="status"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege("batch.manage")),
):
    """Only the batches created while approval was required, with requestedAt / requestedBy and approvedAt / approvedBy
    (the decision's, so a rejected batch has them too)."""
    return service.list_approvals(ctx, course_id=course_id, batch_status=batch_status, p=p)
