"""LMS settings stored in the settings table (key -> json value)."""
from dataclasses import dataclass

from fastapi import Request
from sqlalchemy.orm import Session

from ..core.constants import DEFAULT_CERT_VALID_MONTHS
from ..models import Setting
from ..repositories import settings as repo
from ..schemas.admin import SettingsIn, SettingsOut
from ..core.security import AuthContext
from . import audit

K_APPROVAL = "batch_approval_required"
K_CERT_MONTHS = "cert_valid_months"

DEFAULT_APPROVAL = False
DEFAULT_CERT_MONTHS = DEFAULT_CERT_VALID_MONTHS


@dataclass
class LmsSettings:
    batch_approval_required: bool = DEFAULT_APPROVAL
    cert_valid_months: int | None = None  # None = not set (the course's own validity applies)


def load(db: Session) -> LmsSettings:
    rows = repo.active_values(db)
    out = LmsSettings()
    if isinstance(rows.get(K_APPROVAL), bool):
        out.batch_approval_required = rows[K_APPROVAL]
    if isinstance(rows.get(K_CERT_MONTHS), int) and not isinstance(rows.get(K_CERT_MONTHS), bool):
        out.cert_valid_months = max(0, rows[K_CERT_MONTHS])
    return out


def save(db: Session, actor_id: int, *, approval: bool, cert_months: int) -> None:
    existing = repo.rows_by_key(db)
    for key, value in ((K_APPROVAL, approval), (K_CERT_MONTHS, cert_months)):
        row = existing.get(key)
        if row is None:
            repo.add(db, Setting(key=key, value=value))
        else:
            row.value, row.is_active, row.modified_by = value, True, actor_id


# ------------------------------------------------------------------------------------------- use cases
def get_out(ctx: AuthContext) -> SettingsOut:
    s = load(ctx.db)
    return SettingsOut(
        batch_approval_required=s.batch_approval_required,
        cert_valid_months=s.cert_valid_months if s.cert_valid_months is not None else DEFAULT_CERT_MONTHS,
    )


def update(ctx: AuthContext, request: Request, body: SettingsIn) -> SettingsOut:
    save(
        ctx.db, ctx.user_id,
        approval=body.batch_approval_required, cert_months=body.cert_valid_months,
    )
    audit.record(
        ctx.db, request, action="settings_updated", actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="settings", details=body.model_dump(by_alias=True),
    )
    ctx.db.commit()
    return get_out(ctx)
