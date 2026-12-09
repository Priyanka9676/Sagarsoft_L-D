"""SCORM delivery: POST /lms/content/{courseId}/launch (Bearer), then the player, package files, progress saves and the
player's keep-alive are authorised from the access token in an HttpOnly cookie (see services/content.py)."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..schemas.learning import LaunchIn, LaunchOut, PreviewIn, ProgressIn
from ..core.security import AuthContext, require_privilege
from ..services import content as service
from ..services.content import Grant

router = APIRouter(prefix="/content", tags=["LMS Content"])


def content_grant(course_id: int, request: Request, db: Session = Depends(get_db)) -> Grant:
    return service.load_grant(db, request, course_id)


@router.post("/{course_id}/launch", response_model=LaunchOut)
def launch(
    course_id: int,
    body: LaunchIn,
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(require_privilege("learning.launch")),
):
    return service.launch(ctx, request, response, course_id, body)


@router.post("/{course_id}/preview", response_model=LaunchOut)
def preview(
    course_id: int,
    body: PreviewIn,
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Authoring preview: no enrolment, nothing recorded (see services/content.preview)."""
    return service.preview(ctx, request, response, course_id, body)


@router.get("/{course_id}/player", response_class=HTMLResponse)
def player(course_id: int, m: str | None = Query(None, max_length=120), grant: Grant = Depends(content_grant)):
    return service.player(grant, m)


@router.get("/{course_id}/files/{file_path:path}")
def package_file(course_id: int, file_path: str, grant: Grant = Depends(content_grant)):
    return service.package_file(grant, file_path)


@router.post("/{course_id}/session", status_code=204)
def keep_alive(course_id: int, grant: Grant = Depends(content_grant)):
    """The player's ping while it is open: keeps the access-token cookie fresh."""
    return service.keep_alive(grant)


@router.post("/{course_id}/progress")
def save_progress(
    course_id: int,
    body: ProgressIn,
    request: Request,
    background: BackgroundTasks,
    m: str = Query("", max_length=120),
    grant: Grant = Depends(content_grant),
):
    return service.save_progress(grant, request, background, body, m)
