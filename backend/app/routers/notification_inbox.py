"""/lms/notifications/me: the signed-in user's own in-app notifications (the bell). Every signed-in user has one."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Response, status

from ..schemas.common import PageParams
from ..schemas.notifications import InboxItemOut, InboxPageOut, ReadStateIn, UnreadCountOut, UpdatedCountOut
from ..core.security import AuthContext, current_user
from ..services.notifications import inbox

router = APIRouter(prefix="/notifications/me", tags=["LMS My Notifications"])


@router.get("", response_model=InboxPageOut)
def my_notifications(
    read_filter: Literal["all", "unread", "read"] = Query("all", alias="status"),
    event_type: str | None = Query(None, alias="eventType", max_length=60),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(current_user),
):
    """Newest first, with the unread count (for the badge)."""
    return inbox.page(ctx, read_filter=read_filter, event_type=event_type, p=p)


@router.get("/unread-count", response_model=UnreadCountOut)
def unread_count(response: Response, ctx: AuthContext = Depends(current_user)):
    """Cheap enough to poll."""
    response.headers["Cache-Control"] = "no-store"
    return inbox.unread_count(ctx)


@router.post("/read-all", response_model=UpdatedCountOut)
def read_all(ctx: AuthContext = Depends(current_user)):
    return inbox.read_all(ctx)


@router.patch("/{notification_id}", response_model=InboxItemOut)
def set_read(notification_id: int, body: ReadStateIn, ctx: AuthContext = Depends(current_user)):
    """`{"isRead": true}` marks it read, `{"isRead": false}` unread."""
    return inbox.set_read(ctx, notification_id, body.is_read)


@router.delete("/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
def dismiss(notification_id: int, ctx: AuthContext = Depends(current_user)):
    """Removes it from the inbox (the history keeps it)."""
    inbox.dismiss(ctx, notification_id)
