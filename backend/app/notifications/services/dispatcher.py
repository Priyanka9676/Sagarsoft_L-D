"""Queues one notification event in the caller's transaction.

`notify` works out who receives the event (the type's recipient groups), renders it for each of them, and writes the
in-app notifications and the history rows. E-mails are written as `pending` and sent once the caller has committed
(delivery.py), so an event that rolls back never mails anyone. It never raises: it runs in a savepoint, and a
notification problem is logged and leaves the event that caused it untouched.

Recipients: the learners the event is about (group `learner`), and copies for their reporting managers, admins or HR
(the other groups). A copy of a per-learner event says whose it is; a broadcast event (an announcement, a course update)
reaches each person once however many of the learners they relate to. Whoever caused the event gets no copy of it.
"""
from __future__ import annotations

import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from ...core.enums import NotificationChannel, NotificationEvent, NotificationStatus, RecipientGroup
from ...models import LmsUser, NotificationLog, UserNotification
from ...repositories import users as user_repo
from ..repositories import audience as audience_repo, store as repo
from ...services.branding import organization_name
from . import catalog, config, mail_config, render
from .catalog import EventSpec
from .delivery import deliver_emails

log = logging.getLogger("kanvas.lms.notifications")

G = RecipientGroup
TITLE_MAX, SUBJECT_MAX, MESSAGE_MAX, KEY_MAX = 200, 300, 5000, 160


@dataclass(frozen=True)
class Learner:
    """One learner the event is about, with the values that differ per learner and where the notification leads them."""
    user_id: int
    values: Mapping[str, object] = field(default_factory=dict)
    link: str | None = None  # a path of the web app, given to the learner's own in-app notification only


@dataclass
class Notice:
    """One occurrence of a notification type."""
    event: NotificationEvent
    learners: Sequence[Learner]
    values: Mapping[str, object] = field(default_factory=dict)  # the same for every learner
    entity_type: str | None = None
    entity_id: int | str | None = None
    dedupe_key: str | None = None  # once per recipient and channel (per learner too, unless broadcast)
    actor_id: int | None = None  # who caused it: gets no copy


@dataclass
class Outcome:
    recipients: int = 0
    in_app: int = 0
    emails_queued: int = 0
    email_log_ids: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class _Delivery:
    recipient: LmsUser
    learner: LmsUser
    entry: Learner
    group: RecipientGroup

    @property
    def is_copy(self) -> bool:
        return self.group != G.LEARNER


def notify(db: Session, notice: Notice, background: BackgroundTasks | None = None) -> Outcome:
    """Queues the notice. With `background`, its e-mails are sent after the response; without (the scheduler), the caller
    sends `Outcome.email_log_ids` with deliver_emails() after committing."""
    if not notice.learners:
        return Outcome()
    db.flush()  # the caller's own pending changes: a problem with those is theirs, not swallowed below
    try:
        with db.begin_nested():
            outcome = _queue(db, notice)
    except Exception:  # noqa: BLE001 - a notification must never undo the event that caused it
        log.exception("notification %s could not be queued", notice.event.value)
        return Outcome()
    if outcome.email_log_ids and background is not None:
        background.add_task(deliver_emails, outcome.email_log_ids)
    return outcome


# ------------------------------------------------------------------------------------------------ internals
def _queue(db: Session, notice: Notice) -> Outcome:
    cfg = config.resolve(db, notice.event)
    if not cfg.sends_anything:
        return Outcome()
    deliveries = _audience(db, notice, cfg.spec, set(cfg.recipient_groups))
    if not deliveries:
        return Outcome()
    keys = [_dedupe_key(notice, cfg.spec, d) for d in deliveries]
    already = repo.existing_dedupe(db, {k for k in keys if k})
    company_name = str(notice.values.get("company_name") or organization_name(db))
    mail_cfg = mail_config.current(db)
    smtp_ready = mail_cfg.configured
    email_on = mail_cfg.enabled  # off: in-app only, no e-mail is even recorded
    entity_id = None if notice.entity_id is None else str(notice.entity_id)
    log_entity_id = notice.entity_id if isinstance(notice.entity_id, int) else None
    base = dict(
        event_type=notice.event.value, template_key=notice.event.value,
        entity_type=notice.entity_type, entity_id=log_entity_id, created_by=notice.actor_id, modified_by=notice.actor_id,
    )

    inbox: list[tuple[UserNotification, str | None]] = []
    emails: list[NotificationLog] = []
    for d, key in zip(deliveries, keys):
        values = _values(notice, d, company_name)
        note, prefix = _copy_text(cfg.spec, d)
        if cfg.inapp_enabled and (d.recipient.id, NotificationChannel.IN_APP.value, key) not in already:
            inbox.append((
                UserNotification(
                    user_id=d.recipient.id, event_type=notice.event.value,
                    title=render.single_line(prefix + render.render(cfg.inapp_title, values, escape=False), TITLE_MAX),
                    message=render.render(cfg.inapp_body, values, escape=False).strip()[:MESSAGE_MAX],
                    link=None if d.is_copy else d.entry.link, entity_type=notice.entity_type, entity_id=entity_id,
                    created_by=notice.actor_id, modified_by=notice.actor_id,
                ),
                key,
            ))
        if email_on and cfg.email_enabled and (d.recipient.id, NotificationChannel.EMAIL.value, key) not in already:
            to_addr = email_of(d.recipient)
            status = (
                NotificationStatus.SKIPPED_NOT_CONFIGURED if not smtp_ready
                else NotificationStatus.PENDING if to_addr else NotificationStatus.SKIPPED_NO_RECIPIENT
            )
            emails.append(NotificationLog(
                **base, channel=NotificationChannel.EMAIL, recipient_user_id=d.recipient.id, to_addrs=to_addr,
                subject=render.single_line(prefix + render.render(cfg.subject, values, escape=False), SUBJECT_MAX),
                status=status, dedupe_key=key,
                context={
                    **values,
                    **({"_note": note} if note else {}),
                    # the page the mail's button opens; a copy has none (the learner's page is not the reader's)
                    **({"_link": d.entry.link} if d.entry.link and not d.is_copy else {}),
                },
            ))

    if not inbox and not emails:  # everyone already had it (a reminder the scheduler sent before)
        return Outcome()
    repo.add_all(db, (n for n, _ in inbox))
    db.flush()  # the inbox ids, for their history rows
    in_app_log = [
        NotificationLog(
            **base, channel=NotificationChannel.IN_APP, recipient_user_id=n.user_id, notification_id=n.id, subject=n.title,
            provider="in_app", status=NotificationStatus.SENT, dedupe_key=key,
        )
        for n, key in inbox
    ]
    repo.add_all(db, in_app_log + emails)
    db.flush()
    pending = [e.id for e in emails if e.status == NotificationStatus.PENDING]
    return Outcome(
        recipients=len({n.user_id for n, _ in inbox} | {e.recipient_user_id for e in emails}), in_app=len(inbox),
        emails_queued=len(pending), email_log_ids=pending,
    )


def _audience(db: Session, notice: Notice, spec: EventSpec, groups: set[RecipientGroup]) -> list[_Delivery]:
    """Learners first (so a learner who is also someone's manager gets their own message, not a copy), then copies."""
    learners = {u.id: u for u in user_repo.users_by_ids(db, {e.user_id for e in notice.learners}, active_only=True)}
    managers: dict[int, LmsUser] = {}
    if G.REPORTING_MANAGER in groups:
        manager_ids = {u.manager_user_id for u in learners.values() if u.manager_user_id}
        if manager_ids:
            managers = {u.id: u for u in user_repo.users_by_ids(db, manager_ids, active_only=True)}
    staff = audience_repo.users_with_roles(db, [g.value for g in (G.ADMIN, G.HR) if g in groups])

    out: list[_Delivery] = []
    seen: set = set()

    def add(idx: int, recipient: LmsUser, learner: LmsUser, group: RecipientGroup) -> None:
        if group != G.LEARNER and recipient.id in (learner.id, notice.actor_id):
            return
        key = recipient.id if spec.broadcast else (recipient.id, idx)
        if key not in seen:
            seen.add(key)
            out.append(_Delivery(recipient, learner, notice.learners[idx], group))

    entries = [(i, learners[e.user_id]) for i, e in enumerate(notice.learners) if e.user_id in learners]
    if G.LEARNER in groups:
        for i, u in entries:
            add(i, u, u, G.LEARNER)
    for i, u in entries:
        if u.manager_user_id in managers:
            add(i, managers[u.manager_user_id], u, G.REPORTING_MANAGER)
        for person, role_code in staff:
            add(i, person, u, G(role_code))
    return out


def _values(notice: Notice, d: _Delivery, company_name: str) -> dict[str, str]:
    values = {**notice.values, **d.entry.values, "recipient_name": d.recipient.name}
    values.setdefault("company_name", company_name)
    if not catalog.SPECS[notice.event].broadcast:
        values["learner_name"] = d.learner.name
    return {k: "" if v is None else str(v) for k, v in values.items()}


def _copy_text(spec: EventSpec, d: _Delivery) -> tuple[str | None, str]:
    """(the note at the top of a copy's e-mail, the prefix of its subject / title)."""
    if not d.is_copy:
        return None, ""
    reason = catalog.GROUPS[d.group].copy_reason
    if spec.broadcast:
        who = "the reporting manager of a learner of this course" if d.group == G.REPORTING_MANAGER else reason
        return f"You receive this as {who}.", ""
    return f"This is a copy of a notification sent to {d.learner.name}. You receive it as {reason}.", f"{d.learner.name}: "


def _dedupe_key(notice: Notice, spec: EventSpec, d: _Delivery) -> str | None:
    if not notice.dedupe_key:
        return None
    return (notice.dedupe_key if spec.broadcast else f"{notice.dedupe_key}:u{d.learner.id}")[:KEY_MAX]


def email_of(user: LmsUser) -> str | None:
    return user.email
