"""/lms/announcements: course announcements (`announcement.manage`)."""
from __future__ import annotations

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status

from ..schemas.common import PageParams
from ..schemas.notifications import AnnouncementIn, AnnouncementOut
from ..core.security import AuthContext, require_privilege
from ..services import announcements as service

MANAGE = "announcement.manage"
router = APIRouter(prefix="/announcements", tags=["LMS Announcements"])


@router.post("", response_model=AnnouncementOut, status_code=status.HTTP_201_CREATED)
def post_announcement(
    body: AnnouncementIn, request: Request, background: BackgroundTasks, ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Posts it to the course's active learners (or one batch's) as a Course Announcement notification."""
    return service.create(ctx, request, background, body)


@router.get("")
def list_announcements(
    course_id: int | None = Query(None, alias="courseId"),
    include_withdrawn: bool = Query(False, alias="includeWithdrawn"),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_privilege(MANAGE)),
):
    """Newest first (`AnnouncementOut` items, paged)."""
    return service.list_page(ctx, course_id=course_id, include_withdrawn=include_withdrawn, p=p)


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
def withdraw_announcement(announcement_id: int, request: Request, ctx: AuthContext = Depends(require_privilege(MANAGE))):
    """Withdraws it: it leaves the learners' inboxes (e-mails already sent stay sent)."""
    service.withdraw(ctx, request, announcement_id)
