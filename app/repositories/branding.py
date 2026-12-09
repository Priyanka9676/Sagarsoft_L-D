"""Brand queries: the application's one tenant and its login brand (sign-in page, Admin Panel > Branding, certificates)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Brand, Tenant


def get_active(db: Session, brand_id: int) -> Brand | None:
    """The brand with this id, only while it is switched on."""
    return db.scalar(select(Brand).where(Brand.id == brand_id, Brand.is_active.is_(True)))


def current(db: Session) -> tuple[Tenant, Brand | None] | None:
    """(tenant, brand) of the application: it has a single tenant. `brand` is None until one is saved; the whole answer
    is None before setup (python -m app.setup_db)."""
    stmt = (
        select(Tenant, Brand).outerjoin(Brand, Brand.id == Tenant.brand_id)
        .where(Tenant.status == "Active").order_by(Tenant.id).limit(1)
    )
    row = db.execute(stmt).first()
    return (row[0], row[1]) if row else None


def is_tenant_host(db: Session, host: str) -> bool:
    """Is `host` (lowercase, with its port when it has one) the domain of the tenant?"""
    found = current(db)
    return found is not None and found[0].domain == host


def tenant_brand(db: Session, tenant_id: int) -> Brand | None:
    """The tenant's brand, active or not; None until one is saved."""
    tenant = db.get(Tenant, tenant_id)
    return db.get(Brand, tenant.brand_id) if tenant is not None and tenant.brand_id is not None else None


def add(db: Session, brand: Brand) -> None:
    """Insert a new brand (the caller flushes to get its id)."""
    db.add(brand)


def link_to_tenant(db: Session, tenant_id: int, brand_id: int) -> None:
    """Make `brand_id` the tenant's login brand (tenants.brand_id)."""
    db.get(Tenant, tenant_id).brand_id = brand_id


def active_brand_logo(db: Session, tenant_id: int) -> tuple[int, str] | None:
    """(brand id, stored logo) of the tenant's active brand; None when it has no active brand, or one without a logo."""
    row = db.execute(
        select(Brand.id, Brand.logo_url)
        .join(Tenant, Tenant.brand_id == Brand.id)
        .where(Tenant.id == tenant_id, Brand.is_active.is_(True), Brand.logo_url.is_not(None))
    ).first()
    return (row[0], row[1]) if row else None


def tenant_and_active_brand(db: Session, tenant_id: int) -> tuple[str | None, Brand | None]:
    """(the tenant's name, its active brand). (None, None) for an unknown tenant; the brand is None when it has none."""
    row = db.execute(
        select(Tenant.name, Brand)
        .outerjoin(Brand, (Brand.id == Tenant.brand_id) & Brand.is_active.is_(True))
        .where(Tenant.id == tenant_id)
    ).first()
    return (row[0], row[1]) if row else (None, None)
