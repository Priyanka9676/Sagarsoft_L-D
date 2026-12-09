"""Tenant course authoring (create, edit, deactivate - own courses only): every route needs `content.view`."""
from fastapi import APIRouter, BackgroundTasks, Depends, File, Query, Request, UploadFile, status

from ..schemas.courses import CourseIn, CourseModuleUpdate, CourseUpdate, QuizQuestionUpdate
from ..services import authoring as service
from ..schemas.authoring import (
    AuthoringOptionsOut, CoverUploadOut, MediaUploadOut, ScormUploadOut, TenantCourseOut, TenantModuleIn,
    TenantModuleOut, TenantQuizQuestionIn, TenantQuizQuestionOut,
)
from ..core.security import AuthContext, require_privilege

router = APIRouter(prefix="/authoring", tags=["LMS Course Authoring"])


@router.get("/options", response_model=AuthoringOptionsOut)
def options(ctx: AuthContext = Depends(require_privilege("content.view"))):
    return service.options(ctx)


@router.post("/uploads/cover", response_model=CoverUploadOut, status_code=status.HTTP_201_CREATED)
def upload_cover(file: UploadFile = File(...), ctx: AuthContext = Depends(require_privilege("content.view"))):
    """Stores a cover image now; pass the returned `coverImage` when creating the course."""
    return service.upload_cover(file)


@router.post("/uploads/media", response_model=MediaUploadOut, status_code=status.HTTP_201_CREATED)
def upload_media(
    kind: str = Query(..., description="The module's content type: image, video, document or hybrid"),
    file: UploadFile = File(...),
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Stores a module attachment now; pass the returned `media` filename when creating the module."""
    return service.upload_media(file, kind)


@router.post("/uploads/scorm", response_model=ScormUploadOut, status_code=status.HTTP_201_CREATED)
def upload_scorm(request: Request, file: UploadFile = File(...), ctx: AuthContext = Depends(require_privilege("content.view"))):
    """Extracts + reads a SCORM ZIP now; pass the returned `packageId` as `scormPackage` when creating the module."""
    return service.upload_scorm(ctx, request, file)


@router.post("/courses", response_model=TenantCourseOut, status_code=status.HTTP_201_CREATED)
def create_course(body: CourseIn, request: Request, ctx: AuthContext = Depends(require_privilege("content.view"))):
    """Creates the course for the caller's tenant: a kan.courses row plus its kan.tenant_courses link. No approval.
    Same body as Kanvas' POST /api/courses. `code` is used when given (409 if taken) and generated when blank;
    price, type, status, lmsCourseId and scormPackage are ignored (the server sets them). The certificate template is
    chosen by `certificateId` only (a tenant's own active template, or the default)."""
    return service.course_out(ctx, service.create_course(ctx, request, body))


@router.post("/courses/{course_id}/modules", response_model=TenantModuleOut, status_code=status.HTTP_201_CREATED)
def create_module(
    course_id: int, body: TenantModuleIn, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Adds one module to a course the caller's tenant created. Media / SCORM come from the upload calls. Learners still
    taking the course get a Course Update notification (at most one a day per course)."""
    return service.create_module(ctx, request, course_id, body, background)


@router.post("/courses/{course_id}/quiz-questions", response_model=TenantQuizQuestionOut, status_code=status.HTTP_201_CREATED)
def create_quiz_question(
    course_id: int, body: TenantQuizQuestionIn, request: Request, ctx: AuthContext = Depends(require_privilege("content.view"))
):
    """Adds one quiz question (needs at least one module first) to a course the caller's tenant created."""
    return service.create_quiz_question(ctx, request, course_id, body)


# Edits are PUT with a partial body (omitted fields stay as they are). Platform courses and other tenants' courses are 404.
@router.put("/courses/{course_id}", response_model=TenantCourseOut)
def update_course(
    course_id: int, body: CourseUpdate, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Edits a course the caller's tenant created. Same body as Kanvas' PATCH /api/courses/{id}. `status`
    ("Active"/"Inactive") deactivates or reactivates it; deactivating needs a `reason` of 3+ characters."""
    return service.course_out(ctx, service.update_course(ctx, request, course_id, body, background))


@router.put("/courses/{course_id}/modules/{module_id}", response_model=TenantModuleOut)
def update_module(
    course_id: int, module_id: int, body: CourseModuleUpdate, request: Request, background: BackgroundTasks,
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Edits a module of a course the caller's tenant created (including `status`, to hide or show it)."""
    return service.update_module(ctx, request, course_id, module_id, body, background)


@router.put("/courses/{course_id}/quiz-questions/{question_id}", response_model=TenantQuizQuestionOut)
def update_quiz_question(
    course_id: int, question_id: int, body: QuizQuestionUpdate, request: Request,
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Edits a quiz question of a course the caller's tenant created."""
    return service.update_quiz_question(ctx, request, course_id, question_id, body)


@router.delete("/courses/{course_id}/quiz-questions/{question_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quiz_question(
    course_id: int, question_id: int, request: Request, ctx: AuthContext = Depends(require_privilege("content.view"))
):
    """Deletes a quiz question of a course the caller's tenant created."""
    service.delete_quiz_question(ctx, request, course_id, question_id)
