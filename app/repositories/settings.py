"""lms.tenant_settings queries (key -> jsonb value, one row per tenant and key)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import TenantSetting


def active_values(db: Session, tenant_id: int) -> dict[str, object]:
    """key -> value of the tenant's active settings."""
    return {
        r.key: r.value
        for r in db.scalars(select(TenantSetting).where(TenantSetting.tenant_id == tenant_id, TenantSetting.is_active.is_(True)))
    }


def rows_by_key(db: Session, tenant_id: int) -> dict[str, TenantSetting]:
    """key -> row of every setting row of the tenant, active or not (for upserts)."""
    return {r.key: r for r in db.scalars(select(TenantSetting).where(TenantSetting.tenant_id == tenant_id))}


def add(db: Session, row: TenantSetting) -> None:
    db.add(row)
