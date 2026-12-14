"""Audit log (notifications live in app/notifications/models.py)."""
from __future__ import annotations

from sqlalchemy import BigInteger, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from ..core import enums
from ..core.database import AuditedBase


class LmsAuditLog(AuditedBase):
    __tablename__ = "audit_log"
    __table_args__ = (Index("ix_audit_time", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    actor_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    actor_role: Mapped[str | None] = mapped_column(String(40), nullable=True)
    action: Mapped[str] = mapped_column(String(80))
    entity_type: Mapped[str | None] = mapped_column(String(40), nullable=True)
    entity_id: Mapped[str | None] = mapped_column(String(60), nullable=True)
    outcome: Mapped[enums.AuditOutcome] = mapped_column(
        enums.enum_column(enums.AuditOutcome, 10), default=enums.AuditOutcome.SUCCESS, server_default="success"
    )
    details: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(400), nullable=True)
    request_path: Mapped[str | None] = mapped_column(String(300), nullable=True)
