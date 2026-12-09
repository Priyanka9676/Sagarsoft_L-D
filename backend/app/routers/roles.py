"""Roles & Privileges (role.manage). Roles and the privilege catalog are read from the database only."""
from fastapi import APIRouter, Depends, Request

from ..schemas.admin import PrivilegeOut, RoleOut, RolePrivilegesIn
from ..core.security import AuthContext, require_any_privilege, require_privilege
from ..services import roles as service

router = APIRouter(tags=["LMS Roles"])


@router.get("/roles", response_model=list[RoleOut])
def list_roles(ctx: AuthContext = Depends(require_any_privilege("user.manage", "role.manage"))):
    return service.list_roles(ctx)


@router.get("/privileges", response_model=list[PrivilegeOut])
def list_privileges(ctx: AuthContext = Depends(require_privilege("role.manage"))):
    return service.list_privileges(ctx)


@router.put("/roles/{role_id}/privileges", response_model=RoleOut)
def set_role_privileges(
    role_id: int, body: RolePrivilegesIn, request: Request, ctx: AuthContext = Depends(require_privilege("role.manage"))
):
    return service.set_role_privileges(ctx, request, role_id, body)


@router.post("/roles/{role_id}/privileges/reset", response_model=RoleOut)
def reset_role_privileges(role_id: int, request: Request, ctx: AuthContext = Depends(require_privilege("role.manage"))):
    return service.reset_role_privileges(ctx, request, role_id)
