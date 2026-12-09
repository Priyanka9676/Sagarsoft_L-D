"""lms.notification_templates / notification_log / user_notifications queries. Every function filters on the tenant."""
from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..core.utils import escape_like
from ..core.enums import NotificationChannel, NotificationStatus
from ..models import LmsUser, NotificationLog, NotificationTemplate, UserNotification
from ..schemas.notifications import LogFilter


# ------------------------------------------------------------------------------------------------ templates
def _visible(tenant_id: int):
    return (NotificationTemplate.tenant_id == tenant_id) | NotificationTemplate.tenant_id.is_(None)


def visible_templates(db: Session, tenant_id: int) -> list[NotificationTemplate]:
    """Default rows (tenant_id IS NULL) and the tenant's own overrides."""
    return list(db.scalars(select(NotificationTemplate).where(_visible(tenant_id))))


def tenant_override(db: Session, tenant_id: int, template_key: str) -> NotificationTemplate | None:
    return db.scalars(
        select(NotificationTemplate).where(
            NotificationTemplate.tenant_id == tenant_id, NotificationTemplate.template_key == template_key
        )
    ).first()


def template_rows(db: Session, tenant_id: int, template_key: str) -> list[NotificationTemplate]:
    """The tenant's override and/or the default row (tenant_id IS NULL) of one template key."""
    return list(
        db.scalars(select(NotificationTemplate).where(NotificationTemplate.template_key == template_key, _visible(tenant_id)))
    )


def default_template_keys(db: Session) -> set[str]:
    return set(db.scalars(select(NotificationTemplate.template_key).where(NotificationTemplate.tenant_id.is_(None))))


def add_template(db: Session, template: NotificationTemplate) -> None:
    db.add(template)


def delete_template(db: Session, template: NotificationTemplate) -> None:
    db.delete(template)


# ------------------------------------------------------------------------------------------------ history
def _log_query(tenant_id: int, f: LogFilter, *columns):
    """The history rows with the recipient's name and, for in-app rows, when they were read."""
    stmt = (
        select(*columns)
        .select_from(NotificationLog)
        .outerjoin(LmsUser, (LmsUser.tenant_id == NotificationLog.tenant_id) & (LmsUser.id == NotificationLog.recipient_user_id))
        .outerjoin(UserNotification, UserNotification.id == NotificationLog.notification_id)
        .where(NotificationLog.tenant_id == tenant_id, NotificationLog.is_active.is_(True))
    )
    if f.event_type:
        stmt = stmt.where(NotificationLog.event_type == f.event_type)
    if f.status is not None:
        stmt = stmt.where(NotificationLog.status == f.status)
    if f.channel is not None:
        stmt = stmt.where(NotificationLog.channel == f.channel)
    if f.recipient_user_id is not None:
        stmt = stmt.where(NotificationLog.recipient_user_id == f.recipient_user_id)
    if f.q and f.q.strip():
        like = "%" + escape_like(f.q.strip()) + "%"
        stmt = stmt.where(
            NotificationLog.subject.ilike(like, escape="\\")
            | NotificationLog.to_addrs.ilike(like, escape="\\")
            | LmsUser.name.ilike(like, escape="\\")
        )
    return f.date_range.apply(stmt, NotificationLog.sent_at)


_LOG_COLUMNS = (NotificationLog, LmsUser.name, UserNotification.read_at)


def search_logs(db: Session, tenant_id: int, f: LogFilter, *, limit: int, offset: int):
    """(rows of (log, recipient name, read_at), total)."""
    stmt = _log_query(tenant_id, f, *_LOG_COLUMNS)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(NotificationLog.sent_at.desc(), NotificationLog.id.desc()).limit(limit).offset(offset)).all()
    return rows, total


def logs_for_export(db: Session, tenant_id: int, f: LogFilter, *, limit: int):
    stmt = _log_query(tenant_id, f, *_LOG_COLUMNS)
    return db.execute(stmt.order_by(NotificationLog.sent_at.desc(), NotificationLog.id.desc()).limit(limit)).all()


def log_counts(db: Session, tenant_id: int, f: LogFilter) -> list[tuple[str, str, int, int]]:
    """(channel, status, rows, rows read) of the filtered history, in one query."""
    read = func.count(UserNotification.read_at)  # read_at is set exactly while an inbox row is read
    stmt = _log_query(tenant_id, f, NotificationLog.channel, NotificationLog.status, func.count(), read)
    stmt = stmt.group_by(NotificationLog.channel, NotificationLog.status)
    return [(str(c), str(s), int(n), int(r or 0)) for c, s, n, r in db.execute(stmt)]


def tenant_log(db: Session, tenant_id: int, log_id: int) -> NotificationLog | None:
    return db.scalars(
        select(NotificationLog).where(
            NotificationLog.tenant_id == tenant_id, NotificationLog.id == log_id, NotificationLog.is_active.is_(True)
        )
    ).first()


def add_all(db: Session, rows: Iterable) -> None:
    db.add_all(list(rows))


def existing_dedupe(db: Session, tenant_id: int, keys: set[str]) -> set[tuple[int, str, str]]:
    """(recipient, channel, dedupe key) already in the history among `keys`."""
    if not keys:
        return set()
    rows = db.execute(
        select(NotificationLog.recipient_user_id, NotificationLog.channel, NotificationLog.dedupe_key).where(
            NotificationLog.tenant_id == tenant_id, NotificationLog.dedupe_key.in_(sorted(keys))
        )
    )
    return {(int(r), str(c), k) for r, c, k in rows}


# ------------------------------------------------------------------------------------- e-mail outbox
def claim_pending_emails(db: Session, log_ids: Sequence[int], now: datetime) -> list[NotificationLog]:
    """The pending e-mails among `log_ids`, locked and marked as one more attempt (the caller commits)."""
    if not log_ids:
        return []
    rows = list(
        db.scalars(
            select(NotificationLog)
            .where(
                NotificationLog.id.in_(list(log_ids)), NotificationLog.channel == NotificationChannel.EMAIL,
                NotificationLog.status == NotificationStatus.PENDING,
            )
            .order_by(NotificationLog.id)
            .with_for_update(skip_locked=True)
        )
    )
    for row in rows:
        row.attempts, row.modified_at = (row.attempts or 0) + 1, now
    return rows


def set_email_results(db: Session, results: dict[int, tuple[NotificationStatus, str | None]], now: datetime) -> None:
    for log_id, (status, error) in results.items():
        db.execute(
            update(NotificationLog)
            .where(NotificationLog.id == log_id, NotificationLog.status == NotificationStatus.PENDING)
            .values(status=status, error_message=error, provider="smtp", sent_at=now, modified_at=now)
        )


def stale_pending_ids(db: Session, cutoff: datetime, max_attempts: int, limit: int) -> list[int]:
    """E-mails still pending since before `cutoff` (their sender was interrupted) that may be tried again."""
    return list(
        db.scalars(
            select(NotificationLog.id)
            .where(
                NotificationLog.status == NotificationStatus.PENDING, NotificationLog.channel == NotificationChannel.EMAIL,
                NotificationLog.modified_at < cutoff, NotificationLog.attempts < max_attempts,
            )
            .order_by(NotificationLog.id)
            .limit(limit)
        )
    )


def give_up_stale(db: Session, cutoff: datetime, max_attempts: int, now: datetime) -> int:
    """Marks e-mails that stayed pending through every attempt as failed. Returns how many."""
    result = db.execute(
        update(NotificationLog)
        .where(
            NotificationLog.status == NotificationStatus.PENDING, NotificationLog.channel == NotificationChannel.EMAIL,
            NotificationLog.modified_at < cutoff, NotificationLog.attempts >= max_attempts,
        )
        .values(status=NotificationStatus.FAILED, error_message="Interrupted too many times", modified_at=now)
    )
    return result.rowcount or 0


# ------------------------------------------------------------------------------------------------ inbox
def _inbox(tenant_id: int, user_id: int):
    return (
        UserNotification.tenant_id == tenant_id, UserNotification.user_id == user_id, UserNotification.is_active.is_(True),
    )


def inbox_page(
    db: Session, tenant_id: int, user_id: int, *, is_read: bool | None, event_type: str | None, limit: int, offset: int,
) -> tuple[list[UserNotification], int]:
    stmt = select(UserNotification).where(*_inbox(tenant_id, user_id))
    if is_read is not None:
        stmt = stmt.where(UserNotification.is_read.is_(is_read))
    if event_type:
        stmt = stmt.where(UserNotification.event_type == event_type)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(UserNotification.created_at.desc(), UserNotification.id.desc()).limit(limit).offset(offset))
    return list(rows), total


def unread_count(db: Session, tenant_id: int, user_id: int) -> int:
    return db.scalar(
        select(func.count()).select_from(UserNotification).where(*_inbox(tenant_id, user_id), UserNotification.is_read.is_(False))
    ) or 0


def own_notification(db: Session, tenant_id: int, user_id: int, notification_id: int) -> UserNotification | None:
    return db.scalars(select(UserNotification).where(*_inbox(tenant_id, user_id), UserNotification.id == notification_id)).first()


def mark_all_read(db: Session, tenant_id: int, user_id: int, *, now: datetime) -> int:
    """Marks every unread notification of the user read. Returns how many changed."""
    return db.execute(
        update(UserNotification)
        .where(*_inbox(tenant_id, user_id), UserNotification.is_read.is_(False))
        .values(is_read=True, read_at=now, modified_at=now, updated_by=user_id)
        .execution_options(synchronize_session=False)
    ).rowcount or 0


def withdraw_entity(db: Session, tenant_id: int, entity_type: str, entity_id: str, now: datetime, actor_id: int) -> int:
    """Removes every inbox notification about one entity (e.g. a withdrawn announcement). Returns how many."""
    return db.execute(
        update(UserNotification)
        .where(
            UserNotification.tenant_id == tenant_id, UserNotification.entity_type == entity_type,
            UserNotification.entity_id == entity_id, UserNotification.is_active.is_(True),
        )
        .values(is_active=False, modified_at=now, updated_by=actor_id)
        .execution_options(synchronize_session=False)
    ).rowcount or 0


def add(db: Session, row: UserNotification | NotificationLog) -> None:
    db.add(row)
