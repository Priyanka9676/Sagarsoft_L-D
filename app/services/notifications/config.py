"""A notification type's configuration as it applies to a tenant: the tenant's row, else the default row, else the built-in
default (catalog.py), field by field for the in-app texts and the delivery settings (a NULL column = the default)."""
from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy.orm import Session

from ...core.enums import NotificationEvent, RecipientGroup
from ...models import NotificationTemplate
from ...repositories import notifications as repo
from . import catalog
from .catalog import EventSpec


@dataclass(frozen=True)
class TypeConfig:
    spec: EventSpec
    row: NotificationTemplate | None  # the row in effect; None = no row, built-in defaults only
    is_enabled: bool
    subject: str
    body_html: str
    inapp_title: str
    inapp_body: str
    email_enabled: bool
    inapp_enabled: bool
    recipient_groups: tuple[RecipientGroup, ...]
    reminder_days: tuple[int, ...]  # empty for a type that is not a reminder

    @property
    def event(self) -> NotificationEvent:
        return self.spec.event

    @property
    def is_customized(self) -> bool:
        """The tenant has its own row (it changed something)."""
        return self.row is not None and self.row.tenant_id is not None

    @property
    def sends_anything(self) -> bool:
        return self.is_enabled and (self.email_enabled or self.inapp_enabled) and bool(self.recipient_groups)


def clean_groups(spec: EventSpec, value) -> tuple[RecipientGroup, ...]:
    """The stored groups the type allows, in a stable order; anything else is dropped."""
    wanted = {str(v) for v in value} if isinstance(value, list) else set()
    return tuple(g for g in spec.allowed_groups if g.value in wanted)


def clean_days(value) -> tuple[int, ...]:
    """Distinct whole days in range, largest first."""
    days = {v for v in value if isinstance(v, int) and not isinstance(v, bool)} if isinstance(value, list) else set()
    return tuple(sorted((d for d in days if 0 <= d <= catalog.MAX_REMINDER_DAYS), reverse=True))[: catalog.MAX_REMINDERS]


def _pick(stored, default):
    return default if stored is None else stored


def effective(spec: EventSpec, row: NotificationTemplate | None) -> TypeConfig:
    if row is None:
        return TypeConfig(
            spec, None, True, spec.subject, spec.body_html, spec.inapp_title, spec.inapp_body, spec.email_enabled,
            spec.inapp_enabled, spec.recipient_groups, spec.reminder_days or (),
        )
    groups = spec.recipient_groups if row.recipient_groups is None else clean_groups(spec, row.recipient_groups)
    days = (spec.reminder_days or ()) if row.reminder_days is None else clean_days(row.reminder_days)
    return TypeConfig(
        spec=spec, row=row, is_enabled=bool(row.is_active), subject=row.subject, body_html=row.body_html,
        inapp_title=row.inapp_title or spec.inapp_title, inapp_body=row.inapp_body or spec.inapp_body,
        email_enabled=bool(_pick(row.email_enabled, spec.email_enabled)),
        inapp_enabled=bool(_pick(row.inapp_enabled, spec.inapp_enabled)),
        recipient_groups=groups, reminder_days=days if spec.supports_reminders else (),
    )


def _in_effect(rows: list[NotificationTemplate], tenant_id: int) -> NotificationTemplate | None:
    return next((r for r in rows if r.tenant_id == tenant_id), None) or next((r for r in rows if r.tenant_id is None), None)


def resolve(db: Session, tenant_id: int, event: NotificationEvent) -> TypeConfig:
    return effective(catalog.SPECS[event], _in_effect(repo.template_rows(db, tenant_id, event.value), tenant_id))


def resolve_all(db: Session, tenant_id: int) -> dict[NotificationEvent, TypeConfig]:
    """Every type, in catalog order, from one query."""
    by_key: dict[str, list[NotificationTemplate]] = {}
    for r in repo.visible_templates(db, tenant_id):
        by_key.setdefault(r.template_key, []).append(r)
    return {e: effective(s, _in_effect(by_key.get(e.value, []), tenant_id)) for e, s in catalog.SPECS.items()}
