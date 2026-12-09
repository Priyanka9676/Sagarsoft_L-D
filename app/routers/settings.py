"""GET/PUT /lms/settings (settings.manage)."""
from fastapi import APIRouter, Depends, Request

from ..schemas.admin import SettingsIn, SettingsOut
from ..core.security import AuthContext, require_privilege
from ..services import settings as service

router = APIRouter(tags=["LMS Settings"])


@router.get("/settings", response_model=SettingsOut)
def get_settings_route(ctx: AuthContext = Depends(require_privilege("settings.manage"))):
    return service.get_out(ctx)


@router.put("/settings", response_model=SettingsOut)
def put_settings(body: SettingsIn, request: Request, ctx: AuthContext = Depends(require_privilege("settings.manage"))):
    return service.update(ctx, request, body)
