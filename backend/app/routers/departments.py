"""/lms/departments: the list the Department drop-downs offer."""
from fastapi import APIRouter, Depends

from ..core.security import AuthContext, require_privilege
from ..services import departments as service

router = APIRouter(prefix="/departments", tags=["LMS Departments"])


@router.get("", response_model=list[str])
def list_departments(ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return service.list_names(ctx)
