"""/lms/course-masters/{grades|bands}: the lists a course's grades and bands are picked from (course_category.manage)."""
from typing import Literal

from fastapi import APIRouter, Depends, Request, status

from ..core.security import AuthContext, require_privilege
from ..schemas.platform import MasterIn, MasterOut, MasterUpdate
from ..services import course_masters as service

router = APIRouter(prefix="/course-masters", tags=["LMS Grades and Bands"])

Kind = Literal["grades", "bands"]
_manager = require_privilege("course_category.manage")


@router.get("/{kind}", response_model=list[MasterOut])
def list_masters(kind: Kind, ctx: AuthContext = Depends(_manager)):
    return service.list_all(ctx, kind)


@router.post("/{kind}", response_model=MasterOut, status_code=status.HTTP_201_CREATED)
def create_master(kind: Kind, body: MasterIn, request: Request, ctx: AuthContext = Depends(_manager)):
    return service.create(ctx, request, kind, body)


@router.patch("/{kind}/{row_id}", response_model=MasterOut)
def update_master(kind: Kind, row_id: int, body: MasterUpdate, request: Request, ctx: AuthContext = Depends(_manager)):
    return service.update(ctx, request, kind, row_id, body)
