"""Users (user.manage): list, reporting-to options, Excel template and import, create, patch, reset-password."""
from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile, status

from ..schemas.admin import (
    AzureSyncOut, ReportingToOut, TempPasswordOut, UserCreatedOut, UserCreateIn, UserFilterOptionsOut, UserImportOut, UserOut,
    UserPatchIn,
)
from ..schemas.common import PageParams
from ..core.security import AuthContext, require_privilege, require_any_privilege
from ..services import azure_sync, user_excel, user_import, users as service

router = APIRouter(prefix="/users", tags=["LMS Users"])

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


@router.get("")
def list_users(
    q: str | None = Query(None, max_length=100),
    role_code: str | None = Query(None, alias="roleCode", max_length=40),
    is_active: bool | None = Query(None, alias="isActive"),
    department: str | None = Query(None, max_length=1000, description="Comma-separated; any of them matches"),
    location: str | None = Query(None, max_length=120),
    course_id: int | None = Query(None, alias="courseId"),
    band: str | None = Query(None, max_length=300, description="Comma-separated; any of them matches"),
    grade: str | None = Query(None, max_length=300, description="Comma-separated; any of them matches"),
    org: str | None = Query(None, max_length=10),
    p: PageParams = Depends(),
    # read-only list: also open to batch.manage (learner picker); writes stay under user.manage
    ctx: AuthContext = Depends(require_any_privilege("user.manage", "batch.manage")),
):
    return service.list_users(
        ctx, q=q, role_code=role_code, is_active=is_active, department=department, location=location, p=p, course_id=course_id,
        band=band, grade=grade, org=org,
    )


@router.get("/filter-options", response_model=UserFilterOptionsOut)  # declared before /{user_id}
def filter_options(ctx: AuthContext = Depends(require_any_privilege("user.manage", "batch.manage"))):
    return service.filter_options(ctx)


@router.get("/export")  # declared before /{user_id}; a blank Excel template for the bulk upload
def export_users(ctx: AuthContext = Depends(require_privilege("user.manage"))):
    file = user_excel.build_template(ctx)
    return Response(
        file.content, media_type=XLSX_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{file.filename}"', "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/reporting-to", response_model=list[ReportingToOut])  # declared before /{user_id}; the add-user dropdown
def reporting_to_options(ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return service.reporting_to_options(ctx)


@router.post("/import", response_model=UserImportOut)  # declared before /{user_id}; creates / updates users from the template
def import_users(request: Request, file: UploadFile = File(...), ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return user_import.import_users(ctx, request, file)


@router.post("/sync-azure", response_model=AzureSyncOut)  # declared before /{user_id}; employees from Microsoft
def sync_azure(
    request: Request, dry_run: bool = Query(True, alias="dryRun"),
    ctx: AuthContext = Depends(require_privilege("user.manage")),
):
    return azure_sync.sync(ctx, request, dry_run)


@router.post("", status_code=status.HTTP_201_CREATED, response_model=UserCreatedOut)
def create_user(body: UserCreateIn, request: Request, ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return service.create_user(ctx, request, body)


@router.patch("/{user_id}", response_model=UserOut)
def patch_user(user_id: int, body: UserPatchIn, request: Request, ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return service.patch_user(ctx, request, user_id, body)


@router.post("/{user_id}/reset-password", response_model=TempPasswordOut)
def reset_password(user_id: int, request: Request, ctx: AuthContext = Depends(require_privilege("user.manage"))):
    return service.reset_password(ctx, request, user_id)
