"""The application's login brand: name, colours and pictures (Admin Panel > Branding, the sign-in page, certificates)."""
from __future__ import annotations

from sqlalchemy import String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import AuditedBase


class Brand(AuditedBase):
    """Branding only. The application has one brand: the first active row (repositories/branding.py). Its old `host`
    column is dropped by sql_change_scripts/16-11-2026/brand_drop_host.sql; nothing here maps it."""

    __tablename__ = "brands"

    id: Mapped[int] = mapped_column(primary_key=True)
    display_name: Mapped[str] = mapped_column(Text)
    short_name: Mapped[str] = mapped_column(Text)
    # Limits are enforced by schemas.BrandIn (a 422 before the database sees a value); the images hold a file name
    # or an http(s) address, the colours a "#rrggbb" value.
    logo_url: Mapped[str | None] = mapped_column(String(80), nullable=True)
    favicon_url: Mapped[str | None] = mapped_column(String(80), nullable=True)
    primary_color: Mapped[str] = mapped_column(String(10))
    secondary_color: Mapped[str] = mapped_column(String(10))
    accent_color: Mapped[str | None] = mapped_column(String(10), nullable=True)
    login_hero_image_url: Mapped[str | None] = mapped_column(String(80), nullable=True)
    login_headline: Mapped[str | None] = mapped_column(String(35), nullable=True)
    login_tagline: Mapped[str | None] = mapped_column(Text, nullable=True)
    login_feature_points: Mapped[list | dict | None] = mapped_column(JSONB, nullable=True)
    # The Branding editor's sign-in layout and extra wording (schemas.BrandLoginPage); NULL: the app's default.
    login_page: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    support_email: Mapped[str | None] = mapped_column(Text, nullable=True)
