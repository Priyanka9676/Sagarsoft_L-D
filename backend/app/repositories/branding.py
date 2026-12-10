"""Brand queries: the application's one login brand (sign-in page, Admin Panel > Branding, certificates)."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Brand


def get_active(db: Session, brand_id: int) -> Brand | None:
    """The brand with this id, only while it is switched on."""
    return db.scalar(select(Brand).where(Brand.id == brand_id, Brand.is_active.is_(True)))


def current(db: Session) -> Brand | None:
    """The application's brand: the first active one. None until one is saved."""
    return db.scalar(select(Brand).where(Brand.is_active.is_(True)).order_by(Brand.id).limit(1))


def the_brand(db: Session) -> Brand | None:
    """The brand the Branding form edits: the active one, else the first. None until one is saved."""
    return db.scalar(select(Brand).order_by(Brand.is_active.desc(), Brand.id).limit(1))


def add(db: Session, brand: Brand) -> None:
    """Insert a new brand (the caller flushes to get its id)."""
    db.add(brand)


def active_brand_logo(db: Session) -> tuple[int, str] | None:
    """(brand id, stored logo) of the active brand; None when there is none, or it has no logo."""
    brand = current(db)
    return (brand.id, brand.logo_url) if brand is not None and brand.logo_url else None
