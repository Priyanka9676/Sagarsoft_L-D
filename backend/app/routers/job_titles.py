"""/lms/job-titles: the designations of the bands and grades chart, for the user form's drop-down."""
from fastapi import APIRouter, Depends

from ..core.security import AuthContext, require_any_privilege
from ..schemas.platform import JobTitleOut
from ..services import audience as service

router = APIRouter(prefix="/job-titles", tags=["LMS Job Titles"])


@router.get("", response_model=list[JobTitleOut])
def list_job_titles(ctx: AuthContext = Depends(require_any_privilege("user.manage", "batch.manage"))):
    return service.title_list(ctx)
