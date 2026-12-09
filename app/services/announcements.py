"""Course announcements (`announcement.manage`): post one to the learners of a course, or of one of its batches - they get
it as a Course Announcement notification (in-app and / or e-mail, as configured) - list them, and withdraw one, which
takes it out of the learners' inboxes."""
from __future__ import annotations

from fastapi import BackgroundTasks, HTTPException, Request, status

from ..core.utils import utcnow
from ..core.enums import NotificationEvent
from ..models import CourseAnnouncement
from ..repositories import (
    announcements as repo, batches as batch_repo, notification_audience as audience_repo,
    notifications as notification_repo,
)
from ..repositories.scope import assigned_course
from ..schemas.common import PageParams, paged
from ..schemas.notifications import AnnouncementIn, AnnouncementOut
from ..core.security import AuthContext
from . import audit
from .notifications import config as notification_config, events

ENTITY = "announcement"


def _out(a: CourseAnnouncement, course_name: str, poster: str | None, batch_name: str | None) -> AnnouncementOut:
    return AnnouncementOut(
        id=a.id, course_id=a.course_id, course_name=course_name, batch_id=a.batch_id, batch_name=batch_name, title=a.title,
        message=a.message, recipient_count=a.recipient_count, is_active=a.is_active, posted_by=a.created_by,
        posted_by_name=poster, created_at=a.created_at,
    )


def create(ctx: AuthContext, request: Request, background: BackgroundTasks, body: AnnouncementIn) -> AnnouncementOut:
    db = ctx.db
    course = assigned_course(db, ctx.tenant_id, body.course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    batch_name = None
    if body.batch_id is not None:
        rows = batch_repo.rows_for_batch(db, ctx.tenant_id, body.batch_id)
        if not rows or rows[0].course_id != course.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
        batch_name = rows[0].name
    if not notification_config.resolve(db, ctx.tenant_id, NotificationEvent.COURSE_ANNOUNCEMENT).sends_anything:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Course announcements are switched off in the notification settings, so nobody would get it"
        )
    learners = audience_repo.course_learners(db, ctx.tenant_id, course.id, utcnow().date(), batch_id=body.batch_id)
    if not learners:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "There are no active learners to announce to")

    a = CourseAnnouncement(
        tenant_id=ctx.tenant_id, course_id=course.id, batch_id=body.batch_id, title=body.title, message=body.message,
        created_by=ctx.user_id, updated_by=ctx.user_id,
    )
    repo.add(db, a)
    db.flush()
    outcome = events.course_announcement(
        db, background, announcement=a, course=course, learners=learners, posted_by=ctx.user.name
    )
    a.recipient_count = outcome.recipients
    audit.record(
        db, request, action="announcement_posted", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type=ENTITY, entity_id=a.id,
        details={"courseId": course.id, "batchId": str(body.batch_id) if body.batch_id else None, "recipients": outcome.recipients},
    )
    db.commit()
    return _out(a, course.name, ctx.user.name, batch_name)


def list_page(ctx: AuthContext, *, course_id: int | None, include_withdrawn: bool, p: PageParams) -> dict:
    rows, total = repo.page(
        ctx.db, ctx.tenant_id, course_id=course_id, include_withdrawn=include_withdrawn, limit=p.page_size, offset=p.offset
    )
    names = repo.batch_names(ctx.db, ctx.tenant_id, [a.batch_id for a, _, _ in rows])
    return paged(
        [_out(a, c, poster, names.get(a.batch_id)).model_dump(by_alias=True, mode="json") for a, c, poster in rows], total, p
    )


def _found(ctx: AuthContext, announcement_id: int):
    row = repo.get(ctx.db, ctx.tenant_id, announcement_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Announcement not found")
    return row


def withdraw(ctx: AuthContext, request: Request, announcement_id: int) -> None:
    """Marks it withdrawn and removes it from the learners' inboxes (e-mails already sent cannot be taken back)."""
    a, _, _ = _found(ctx, announcement_id)
    if not a.is_active:
        return
    a.is_active, a.updated_by = False, ctx.user_id
    removed = notification_repo.withdraw_entity(ctx.db, ctx.tenant_id, ENTITY, str(a.id), utcnow(), ctx.user_id)
    audit.record(
        ctx.db, request, action="announcement_withdrawn", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type=ENTITY, entity_id=a.id, details={"inboxRemoved": removed},
    )
    ctx.db.commit()
