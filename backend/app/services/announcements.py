"""Announcements (`announcement.manage`): post one to an audience - everyone, some roles (narrowed by department and
location), the learners of a course or of one of its batches, or chosen people - who get it as an Announcement
notification (in-app and / or e-mail, as configured); list them, and withdraw one, which takes it out of the inboxes."""
from __future__ import annotations

from dataclasses import dataclass, field

from fastapi import BackgroundTasks, HTTPException, Request, status

from ..core.enums import NotificationEvent
from ..core.utils import utcnow
from ..models import Course, CourseAnnouncement
from ..notifications.repositories import audience as audience_repo, store as notification_repo
from ..notifications.services import config as notification_config, events, mail_config
from ..notifications.services.dispatcher import Learner
from ..repositories import announcements as repo, batches as batch_repo
from ..repositories.scope import find_course
from ..schemas.common import PageParams, paged
from ..schemas.announcements import (
    AnnouncementIn, AnnouncementOut, AudienceIn, AudienceOptionsOut, AudiencePreviewOut, NamedCountOut, PersonOut, RoleOptionOut,
)
from ..core.security import AuthContext
from ..models import LmsUser
from . import audit

ENTITY = "announcement"
LABEL_MAX = 300
SAMPLE_SIZE = 6


@dataclass
class Audience:
    """Who an announcement goes to, resolved from the request."""
    recipients: list[Learner]
    label: str
    course: Course | None = None
    batch_name: str | None = None
    names: list[str] = field(default_factory=list)  # in the order of `recipients`
    stored: dict = field(default_factory=dict)  # what is kept on the announcement


def _invalid(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


def _clip(text: str) -> str:
    return text if len(text) <= LABEL_MAX else text[: LABEL_MAX - 1].rstrip() + "…"


def _narrowing(departments: list[str], locations: list[str]) -> str:
    return " · ".join(part for part in (", ".join(departments), ", ".join(locations)) if part)


def _people_label(names: list[str]) -> str:
    if len(names) <= 2:
        return ", ".join(names)
    return f"{names[0]}, {names[1]} and {len(names) - 2} more"


def _resolve(ctx: AuthContext, body: AudienceIn) -> Audience:
    """The people the audience holds right now. Raises 404 for a course or batch that is not there, 422 for a role that
    does not exist; an audience with nobody in it is returned empty (posting refuses it, the preview shows it)."""
    db = ctx.db
    if body.audience_type == "course":
        course = find_course(db, body.course_id)
        if course is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
        batch_name = None
        if body.batch_id is not None:
            rows = batch_repo.rows_for_batch(db, body.batch_id)
            if not rows or rows[0].course_id != course.id:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
            batch_name = rows[0].name
        pairs = audience_repo.course_learners(db, course.id, utcnow().date(), batch_id=body.batch_id)
        # one person may hold several enrolments of the course: they get it once
        recipients: dict[int, Learner] = {}
        for eid, uid in pairs:
            recipients.setdefault(uid, Learner(uid, link=events.announcement_link(eid)))
        recipients = list(recipients.values())
        names = repo.people_by_ids(db, [r.user_id for r in recipients])
        label = f"{course.name} · {batch_name}" if batch_name else course.name
        return Audience(recipients, _clip(label), course, batch_name, [n for _, n in names],
                        {"batchId": str(body.batch_id) if body.batch_id else None})

    link = events.announcement_link(None)
    if body.audience_type == "people":
        people = repo.people_by_ids(db, body.user_ids)
        return Audience(
            [Learner(i, link=link) for i, _ in people], _clip(_people_label([n for _, n in people]) or "Chosen people"),
            names=[n for _, n in people], stored={"userIds": [i for i, _ in people]},
        )

    role_codes: list[str] = []
    label = "Everyone"
    if body.audience_type == "roles":
        known = repo.role_names(db, body.roles)
        unknown = [r for r in body.roles if r not in known]
        if unknown:
            raise _invalid(f"Unknown role: {', '.join(unknown)}")
        role_codes = list(body.roles)
        label = ", ".join(known[c] for c in role_codes)
    narrowing = _narrowing(body.departments, body.locations)
    if narrowing:
        label = f"{label} · {narrowing}"
    people = repo.people_matching(
        db, role_codes=role_codes, departments=body.departments, locations=body.locations, exclude_user_id=ctx.user_id,
    )  # the poster does not announce to themselves
    return Audience(
        [Learner(i, link=link) for i, _ in people], _clip(label), names=[n for _, n in people],
        stored={"roles": role_codes, "departments": body.departments, "locations": body.locations},
    )


def _out(a: CourseAnnouncement, course_name: str | None, poster: str | None, batch_name: str | None) -> AnnouncementOut:
    stored = a.audience or {}
    return AnnouncementOut(
        id=a.id, audience_type=a.audience_type or "course", audience_label=a.audience_label or course_name or "",
        audience={k: stored.get(k) or [] for k in ("roles", "departments", "locations", "userIds")},
        priority=a.priority or "normal", course_id=a.course_id, course_name=course_name, batch_id=a.batch_id,
        batch_name=batch_name, title=a.title, message=a.message, recipient_count=a.recipient_count, is_active=a.is_active,
        posted_by=a.created_by, posted_by_name=poster, created_at=a.created_at,
    )


def preview(ctx: AuthContext, body: AudienceIn) -> AudiencePreviewOut:
    """How many people posting to the audience would reach, who the first few are, and how they would be told."""
    audience = _resolve(ctx, body)
    cfg = notification_config.resolve(ctx.db, NotificationEvent.COURSE_ANNOUNCEMENT)
    mail = mail_config.current(ctx.db)
    return AudiencePreviewOut(
        count=len(audience.recipients), label=audience.label, sample=audience.names[:SAMPLE_SIZE],
        in_app=cfg.inapp_enabled, email=cfg.email_enabled and mail.enabled and mail.configured, enabled=cfg.sends_anything,
    )


def options(ctx: AuthContext) -> AudienceOptionsOut:
    db = ctx.db
    return AudienceOptionsOut(
        everyone=repo.total_active_people(db),
        roles=[RoleOptionOut(code=c, name=n, count=k) for c, n, k in repo.role_counts(db)],
        departments=[NamedCountOut(name=n, count=k) for n, k in repo.column_counts(db, LmsUser.department)],
        locations=[NamedCountOut(name=n, count=k) for n, k in repo.column_counts(db, LmsUser.location)],
    )


def people(ctx: AuthContext, q: str | None) -> list[PersonOut]:
    return [
        PersonOut(id=int(i), name=n, email=e, department=d, role_name=r) for i, n, e, d, r in repo.search_people(ctx.db, q)
    ]


def create(ctx: AuthContext, request: Request, background: BackgroundTasks, body: AnnouncementIn) -> AnnouncementOut:
    db = ctx.db
    audience = _resolve(ctx, body)
    if not notification_config.resolve(db, NotificationEvent.COURSE_ANNOUNCEMENT).sends_anything:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Announcements are switched off in the notification settings, so nobody would get it"
        )
    if not audience.recipients:
        raise _invalid(
            "There are no active learners to announce to" if body.audience_type == "course"
            else "Nobody matches this audience, so nobody would get it"
        )

    course = audience.course
    a = CourseAnnouncement(
        course_id=course.id if course else None, batch_id=body.batch_id if course else None,
        audience_type=body.audience_type, audience={**audience.stored}, audience_label=audience.label, priority=body.priority,
        title=body.title, message=body.message, created_by=ctx.user_id, modified_by=ctx.user_id,
    )
    repo.add(db, a)
    db.flush()
    outcome = events.course_announcement(
        db, background, announcement=a, course=course, recipients=audience.recipients, audience_label=audience.label,
        posted_by=ctx.user.name,
    )
    a.recipient_count = outcome.recipients
    audit.record(
        db, request, action="announcement_posted", actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type=ENTITY, entity_id=a.id,
        details={
            "audienceType": body.audience_type, "audience": audience.label, "priority": body.priority,
            "courseId": course.id if course else None, "batchId": str(body.batch_id) if body.batch_id else None,
            "recipients": outcome.recipients,
        },
    )
    db.commit()
    return _out(a, course.name if course else None, ctx.user.name, audience.batch_name)


def list_page(
    ctx: AuthContext, *, course_id: int | None, audience_type: str | None, include_withdrawn: bool, p: PageParams,
) -> dict:
    rows, total = repo.page(
        ctx.db, course_id=course_id, audience_type=audience_type, include_withdrawn=include_withdrawn,
        limit=p.page_size, offset=p.offset,
    )
    names = repo.batch_names(ctx.db, [a.batch_id for a, _, _ in rows])
    return paged(
        [_out(a, c, poster, names.get(a.batch_id)).model_dump(by_alias=True, mode="json") for a, c, poster in rows], total, p
    )


def _found(ctx: AuthContext, announcement_id: int):
    row = repo.get(ctx.db, announcement_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Announcement not found")
    return row


def withdraw(ctx: AuthContext, request: Request, announcement_id: int) -> None:
    """Marks it withdrawn and removes it from the recipients' inboxes (e-mails already sent cannot be taken back)."""
    a, _, _ = _found(ctx, announcement_id)
    if not a.is_active:
        return
    a.is_active, a.modified_by = False, ctx.user_id
    removed = notification_repo.withdraw_entity(ctx.db, ENTITY, str(a.id), utcnow(), ctx.user_id)
    audit.record(
        ctx.db, request, action="announcement_withdrawn", actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type=ENTITY, entity_id=a.id, details={"inboxRemoved": removed},
    )
    ctx.db.commit()
