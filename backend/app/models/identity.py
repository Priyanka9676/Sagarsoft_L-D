"""Roles, privileges, users, refresh tokens and the application settings."""
from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import BigInteger, Boolean, CHAR, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from ..core import enums
from ..core.database import ActiveLabel, AuditedBase


class Privilege(AuditedBase):
    __tablename__ = "privileges"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    code: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    module: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")


class Role(AuditedBase):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(String(300), default="", server_default="")


class RolePrivilege(AuditedBase):
    """is_default true: the role's default grant (what "Reset" puts back); false: the Admin Panel's own change of it
    (is_active true grants, false revokes). The privileges a role has are the defaults with the changes on top."""
    __tablename__ = "role_privileges"
    __table_args__ = (UniqueConstraint("role_id", "privilege_id", "is_default", name="uq_role_privileges"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id", ondelete="CASCADE"))
    privilege_id: Mapped[int] = mapped_column(ForeignKey("privileges.id", ondelete="CASCADE"))
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))


class Department(ActiveLabel, AuditedBase):
    """The departments a user or a policy can be given (LmsUser.department holds the name)."""

    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)


class LmsUser(AuditedBase):
    __tablename__ = "users"
    # NULL is allowed (email-only / code-only users); several NULLs do not clash.
    __table_args__ = (
        UniqueConstraint("employee_code", name="uq_users_employee_code"),
        UniqueConstraint("email", name="uq_users_email"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    employee_code: Mapped[str | None] = mapped_column(String(60), nullable=True)
    name: Mapped[str] = mapped_column(String(150))  # display name; "first [middle] last" when the parts are set
    first_name: Mapped[str | None] = mapped_column(String(100), nullable=True)  # null for single-name users (the admin)
    middle_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    mobile_number: Mapped[str | None] = mapped_column(String(20), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)  # plain, lower-cased
    password_hash: Mapped[str] = mapped_column(String(100))
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"))
    department: Mapped[str | None] = mapped_column(String(120), nullable=True)
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    designation: Mapped[str | None] = mapped_column(String(120), nullable=True)
    gender: Mapped[enums.Gender | None] = mapped_column(enums.enum_column(enums.Gender, 10), nullable=True)
    manager_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)  # the L1 manager
    l2_manager_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    # filled by the bulk upload; Band, Grade and Group are not stored, they follow from the designation (job_titles)
    emp_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    date_of_joining: Mapped[date | None] = mapped_column(Date, nullable=True)
    client: Mapped[str | None] = mapped_column(String(120), nullable=True)
    total_experience: Mapped[float | None] = mapped_column(Numeric(4, 1, asdecimal=False), nullable=True)  # years
    # IANA name (e.g. "Asia/Kolkata") the user sees times in; NULL = the organisation's (constants.DISPLAY_TIMEZONE)
    time_zone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    failed_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    locked_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_login: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    token_epoch: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))


class RefreshToken(AuditedBase):
    __tablename__ = "refresh_tokens"
    __table_args__ = (Index("ix_refresh_family", "family_id"), Index("ix_refresh_user", "user_id"))

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    family_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    token_hash: Mapped[str] = mapped_column(CHAR(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class Setting(AuditedBase):
    """Application settings: one row per key, the value a JSON document."""
    __tablename__ = "settings"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    key: Mapped[str] = mapped_column(String(60), unique=True)
    value: Mapped[Any] = mapped_column(JSONB)
