"""The application's tenant, its login brand and the courses it has (tenant_courses)."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    Uuid,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.database import Base
from ..core.utils import utcnow
from .courses import Course


class Brand(Base):
    """Branding only (the tenant LMS login page). Which domain shows it is `tenants.domain` -> `tenants.brand_id`, not
    this table. The table was created by hand, so these columns mirror it (its old `host` column is dropped by
    sql_change_scripts/16-11-2026/brand_drop_host.sql; nothing here maps it)."""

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
    # The Branding editor's sign-in layout and extra wording (schemas.BrandLoginPage); NULL: the tenant app's default.
    login_page: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    support_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=True)
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=True)


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True)
    industry: Mapped[str] = mapped_column(String(80), default="Other")
    country: Mapped[str] = mapped_column(String(80), default="India")
    address: Mapped[str] = mapped_column(String(300), default="")
    billing_contact_name: Mapped[str] = mapped_column(String(120), default="")
    billing_email: Mapped[str] = mapped_column(String(200), default="")
    billing_phone: Mapped[str] = mapped_column(String(40), default="")
    lms_admin_name: Mapped[str] = mapped_column(String(120), default="")
    lms_admin_email: Mapped[str] = mapped_column(String(200), default="")
    # ON DELETE NO ACTION, as in the database: a brand a tenant still uses can't be deleted (brand_admin.delete answers 409).
    brand_id: Mapped[int | None] = mapped_column(ForeignKey("brands.id", name="fk_tenants_brand"), nullable=True, index=True)
    # The certificate every Kanvas catalog course of the tenant issues: a CertificateTemplate.certificate_id (shared by
    # every version of the template, so an edit never needs the tenant touched). Picked on Create / Edit Tenant next to
    # Branding; a new tenant gets the template marked is_default. NULL: the default template.
    certificate_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True, index=True)
    # The one domain the tenant is served from: lowercase, with the port when it has one (`acme.localhost:5713`); unique
    # and required. Its login branding is `brand_id` (app/repositories/brands.py, app/cors.py).
    domain: Mapped[str] = mapped_column(String(255), unique=True)
    users: Mapped[int] = mapped_column(Integer, default=0)
    user_limit: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(10), default="Active", index=True)
    # Switches on General Policy Documents in the tenant LMS: only then do its users get the `policies` privileges.
    enable_hr_policies: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    tenant_courses: Mapped[list[TenantCourse]] = relationship(
        back_populates="tenant", cascade="all, delete-orphan", lazy="selectin"
    )


class TenantCourse(Base):
    __tablename__ = "tenant_courses"

    tenant_id: Mapped[int] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), primary_key=True)
    source: Mapped[str] = mapped_column(String(10), default="included")  # included | purchased | assigned

    tenant: Mapped[Tenant] = relationship(back_populates="tenant_courses")
    course: Mapped[Course] = relationship(lazy="joined")
