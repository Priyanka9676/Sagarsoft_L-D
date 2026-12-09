"""Roles, users, refresh tokens, tenant settings. Mirrors lms_schema_proposal.md sections 0-1."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger, Boolean, CHAR, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, String, Text,
    UniqueConstraint, text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core.config import get_settings
from ..core import enums
from ..core.database import LmsBase, kfk
from ..core.utils import utcnow
from .tenant import Tenant  # noqa: F401  (registers the Kanvas tables so the foreign keys resolve)

_SCHEMA = {"schema": get_settings().lms_schema}
_LMS = get_settings().lms_schema


def lfk(target: str) -> str:
    return f"{_LMS}.{target}"


class Privilege(LmsBase):
    __tablename__ = "privileges"

    code: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    module: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))


class Role(LmsBase):
    __tablename__ = "roles"

    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))


class RolePrivilege(LmsBase):
    """tenant_id NULL = platform default mapping; tenant_id set = that tenant's override row."""
    __tablename__ = "role_privileges"
    __table_args__ = (
        Index("ux_rolepriv_default", "role_id", "privilege_id", unique=True, postgresql_where=text("tenant_id IS NULL")),
        Index("ux_rolepriv_tenant", "tenant_id", "role_id", "privilege_id", unique=True, postgresql_where=text("tenant_id IS NOT NULL")),
        _SCHEMA,
    )

    tenant_id: Mapped[int | None] = mapped_column(ForeignKey(kfk("tenants.id")), nullable=True)
    role_id: Mapped[int] = mapped_column(ForeignKey(lfk("roles.id"), ondelete="CASCADE"))
    privilege_id: Mapped[int] = mapped_column(ForeignKey(lfk("privileges.id"), ondelete="CASCADE"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    granted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    granted_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class LmsUser(LmsBase):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id"),
        # Per tenant: the tenant is known from the host name at login, so two tenants may hold the same code or email.
        # NULL is allowed (email-only / code-only users); several NULLs do not clash.
        UniqueConstraint("tenant_id", "employee_code", name="uq_users_tenant_employee_code"),
        UniqueConstraint("tenant_id", "email", name="uq_users_tenant_email"),
        ForeignKeyConstraint(["tenant_id", "manager_user_id"], [lfk("users.tenant_id"), lfk("users.id")]),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    employee_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    name: Mapped[str] = mapped_column(String(150))  # display name; "first [middle] last" when the parts are set
    first_name: Mapped[str | None] = mapped_column(String(100), nullable=True)  # null for single-name users (tenant admin)
    middle_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    mobile_number: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)  # plain, lower-cased
    email_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    email_hash: Mapped[str | None] = mapped_column(CHAR(64), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(100))
    role_id: Mapped[int] = mapped_column(ForeignKey(lfk("roles.id")))
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    designation: Mapped[str | None] = mapped_column(String(120), nullable=True)
    gender: Mapped[enums.Gender | None] = mapped_column(enums.enum_column(enums.Gender, 10), nullable=True)
    manager_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # IANA name (e.g. "Asia/Kolkata") the user sees times in; NULL = the organisation's (constants.DISPLAY_TIMEZONE)
    time_zone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    token_epoch: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))


class RefreshToken(LmsBase):
    __tablename__ = "refresh_tokens"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id", "user_id"], [lfk("users.tenant_id"), lfk("users.id")], ondelete="CASCADE"),
        Index("ix_refresh_family", "family_id"),
        Index("ix_refresh_user", "tenant_id", "user_id"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(Integer)
    user_id: Mapped[int] = mapped_column(BigInteger)
    family_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))


class TenantSetting(LmsBase):
    __tablename__ = "tenant_settings"
    __table_args__ = (UniqueConstraint("tenant_id", "key"), _SCHEMA)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    key: Mapped[str] = mapped_column(String(60))
    value: Mapped[Any] = mapped_column(JSONB)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
