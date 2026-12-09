"""The signed-in user's own in-app notifications (the bell): list, unread count, mark read or unread, dismiss.
Only ever the caller's own rows: someone else's notification behaves exactly like a missing one (404)."""
from __future__ import annotations

from typing import Literal

from fastapi import HTTPException, status

from ...core.utils import utcnow
from ...models import UserNotification
from ...repositories import notifications as repo
from ...schemas.common import PageParams
from ...schemas.notifications import InboxItemOut, InboxPageOut, UnreadCountOut, UpdatedCountOut
from ...core.security import AuthContext
from . import catalog

ReadFilter = Literal["all", "unread", "read"]


def item_out(n: UserNotification) -> InboxItemOut:
    spec = catalog.spec(n.event_type)
    return InboxItemOut(
        id=n.id, event_type=n.event_type, event_name=spec.name if spec else n.event_type, title=n.title, message=n.message,
        link=n.link, entity_type=n.entity_type, entity_id=n.entity_id, is_read=n.is_read, read_at=n.read_at,
        created_at=n.created_at,
    )


def _own(ctx: AuthContext, notification_id: int) -> UserNotification:
    row = repo.own_notification(ctx.db, ctx.tenant_id, ctx.user_id, notification_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Notification not found")
    return row


def _unread(ctx: AuthContext) -> int:
    return repo.unread_count(ctx.db, ctx.tenant_id, ctx.user_id)


def page(ctx: AuthContext, *, read_filter: ReadFilter, event_type: str | None, p: PageParams) -> InboxPageOut:
    is_read = {"all": None, "unread": False, "read": True}[read_filter]
    rows, total = repo.inbox_page(
        ctx.db, ctx.tenant_id, ctx.user_id, is_read=is_read, event_type=event_type, limit=p.page_size, offset=p.offset
    )
    return InboxPageOut(
        items=[item_out(n) for n in rows], total=total, page=p.page, page_size=p.page_size, unread_count=_unread(ctx)
    )


def unread_count(ctx: AuthContext) -> UnreadCountOut:
    return UnreadCountOut(unread_count=_unread(ctx))


def set_read(ctx: AuthContext, notification_id: int, is_read: bool) -> InboxItemOut:
    row = _own(ctx, notification_id)
    if row.is_read != is_read:
        row.is_read, row.read_at, row.updated_by = is_read, utcnow() if is_read else None, ctx.user_id
        ctx.db.commit()
    return item_out(row)


def read_all(ctx: AuthContext) -> UpdatedCountOut:
    updated = repo.mark_all_read(ctx.db, ctx.tenant_id, ctx.user_id, now=utcnow())
    ctx.db.commit()
    return UpdatedCountOut(updated=updated, unread_count=_unread(ctx))


def dismiss(ctx: AuthContext, notification_id: int) -> None:
    """Removes it from the inbox (the history keeps it)."""
    row = _own(ctx, notification_id)
    row.is_active, row.updated_by = False, ctx.user_id
    ctx.db.commit()
