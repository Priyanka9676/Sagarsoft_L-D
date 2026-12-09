"""Writes lms.audit_log rows inside the caller's transaction (the caller commits)."""
from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from ..core.enums import AuditOutcome
from ..models import LmsAuditLog
from ..repositories import audit_log as repo


def _ip(request: Request | None) -> str | None:
    if request is None or request.client is None:
        return None
    return request.client.host[:45]


def record(
    db: Session,
    request: Request | None,
    *,
    action: str,
    tenant_id: int | None,
    actor_user_id: int | None = None,
    actor_role: str | None = None,
    entity_type: str | None = None,
    entity_id: Any = None,
    outcome: AuditOutcome = AuditOutcome.SUCCESS,
    details: dict | None = None,
) -> None:
    repo.add(
        db,
        LmsAuditLog(
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            actor_role=actor_role,
            action=action[:80],
            entity_type=entity_type,
            entity_id=None if entity_id is None else str(entity_id)[:60],
            outcome=outcome,
            details=details,
            ip_address=_ip(request),
            user_agent=(request.headers.get("user-agent", "")[:400] if request else None) or None,
            request_path=(request.url.path[:300] if request else None),
            created_by=actor_user_id,
        )
    )
