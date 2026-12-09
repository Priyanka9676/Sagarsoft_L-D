"""lms.refresh_tokens queries."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..models import RefreshToken


def add(db: Session, token: RefreshToken) -> None:
    db.add(token)


def by_hash(db: Session, token_hash: str, *, lock: bool = False) -> RefreshToken | None:
    q = select(RefreshToken).where(RefreshToken.token_hash == token_hash)
    if lock:
        q = q.with_for_update()
    return db.scalars(q).first()


def revoke_user_tokens(db: Session, tenant_id: int, user_id: int, now: datetime) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.tenant_id == tenant_id, RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now, is_active=False)
    )


def revoke_users_tokens(db: Session, tenant_id: int, user_ids, now: datetime) -> None:
    """revoke_user_tokens for many users in one statement."""
    if not user_ids:
        return
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.tenant_id == tenant_id, RefreshToken.user_id.in_(list(user_ids)), RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now, is_active=False)
    )


def revoke_family(db: Session, family_id: uuid.UUID, now: datetime) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.family_id == family_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now, is_active=False)
    )
