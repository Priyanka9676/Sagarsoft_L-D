"""/lms/announcements: announcements to everyone, some roles, a course or chosen people (`announcement.manage`)."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from ..schemas.common import PageParams
from ..schemas.announcements import (
    AnnouncementIn, AnnouncementOut, AudienceIn, AudienceOptionsOut, AudiencePreviewOut, AudienceType, PersonOut,
)
from ..core.security import AuthContext, require_privilege
from ..services import announcements as service

MANAGE = "announcement.manage"
router = APIRouter(prefix="/announcements", tags=["LMS Announcements"])


@router.post("", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
def post_announcement(
    body: AnnouncementIn, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Posts it to the audience (everyone, roles, a course's active learners or one batch's, chosen people) as an
    Announcement notification."""
    return service.create(ctx, request, background, body)


@router.get("/audience-options", response_model=AudienceOptionsOut)
def audience_options(ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """The roles, departments and locations to pick from, each with how many active people it holds."""
    return service.options(ctx)


@router.get("/people", response_model=list[PersonOut])
def find_people(q: str | None = Query(None, max_length=100), ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Active people whose name, e-mail or employee code contains `q` (at most 20): the "specific people" picker."""
    return service.people(ctx, q)


@router.post("/audience-preview", response_model=AudiencePreviewOut)
def audience_preview(body: AudienceIn, ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """How many people the audience holds right now, the first few of them, and how they would be told."""
    return service.preview(ctx, body)


@router.get("")
def list_announcements(
    course_id: int | None = Query(None, alias="courseId"),
    audience_type: AudienceType | None = Query(None, alias="audienceType"),
    include_withdrawn: bool = Query(False, alias="includeWithdrawn"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Newest first (`AnnouncementOut` items, paged)."""
    return service.list_page(ctx, course_id=course_id, audience_type=audience_type, include_withdrawn=include_withdrawn, p=p)


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_announcement(announcement_id: int, request: Request, ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Withdraws it: it leaves the recipients' inboxes (e-mails already sent stay sent)."""
    service.withdraw(ctx, request, announcement_id)
