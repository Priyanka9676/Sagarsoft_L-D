"""/lms/course-categories: read with content.view, settings.manage or course_category.manage, changed with course_category.manage."""
from fastapi import APIRouter, Depends, Request, status

from ..schemas.platform import CategoryIn, CategoryOut, CategoryUpdate
from ..core.security import AuthContext, require_privilege, require_any_privilege
from ..services import categories as service

router = APIRouter(prefix="/course-categories", tags=["LMS Course Categories"])


@router.get("", response_model=list[CategoryOut])
def list_categories(ctx: AuthContext = Depends(require_any_privilege("content.view", "settings.manage", "course_category.manage"))):
    return service.list_all(ctx)


@router.post("", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(body: CategoryIn, request: Request, ctx: AuthContext = Depends(require_privilege("course_category.manage"))):
    return service.create(ctx, request, body)


@router.patch("/{category_id}", response_model=CategoryOut)
def update_category(
    category_id: int, body: CategoryUpdate, request: Request, ctx: AuthContext = Depends(require_privilege("course_category.manage")),
):
    return service.update(ctx, request, category_id, body)
