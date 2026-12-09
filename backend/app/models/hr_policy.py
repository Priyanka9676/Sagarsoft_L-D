"""General Policy Documents (sql_change_scripts/01-12-2026/lms_hr_policy_tables.sql). Every row carries its tenant and
every link between these tables includes it, so a row can never point into another tenant."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    BigInteger, Boolean, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, String, Text, UniqueConstraint, text,
)
from sqlalchemy.orm import Mapped, mapped_column

from ..core.utils import utcnow
from ..core import enums
from ..core.database import LmsBase, kfk
from .identity import _SCHEMA, lfk

_ACTIVE = dict(default=True, server_default=text("true"))


class HrPolicy(LmsBase):
    """is_active False = removed (soft delete). department / location NULL = applies to all."""
    __tablename__ = "hr_policies"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_hrpol_tenant_id"),
        # Number and name are unique (ignoring case) among a tenant's ACTIVE policies: a removed policy frees both.
        Index(
            "ux_hrpol_active_number", "tenant_id", text("lower(policy_number)"), unique=True,
            postgresql_where=text("is_active"), sqlite_where=text("is_active"),
        ),
        Index(
            "ux_hrpol_active_name", "tenant_id", text("lower(policy_name)"), unique=True,
            postgresql_where=text("is_active"), sqlite_where=text("is_active"),
        ),
        # Policies and versions point at each other, so these two are added after both tables exist.
        ForeignKeyConstraint(
            ["tenant_id", "id", "current_version_id"],
            [lfk("hr_policy_versions.tenant_id"), lfk("hr_policy_versions.policy_id"), lfk("hr_policy_versions.id")],
            name="fk_hrpol_current_version", use_alter=True,
        ),
        ForeignKeyConstraint(
            ["tenant_id", "id", "published_version_id"],
            [lfk("hr_policy_versions.tenant_id"), lfk("hr_policy_versions.policy_id"), lfk("hr_policy_versions.id")],
            name="fk_hrpol_published_version", use_alter=True,
        ),
        _SCHEMA,
    )

    # autoincrement is explicit because SQLAlchemy stops assuming it for a column that is also part of a foreign key
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    policy_number: Mapped[str] = mapped_column(String(60))
    policy_name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    department: Mapped[str | None] = mapped_column(String(150), nullable=True)
    location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_mandatory: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    current_version_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # latest upload
    published_version_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # live
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)


class HrPolicyVersion(LmsBase):
    """One uploaded file."""
    __tablename__ = "hr_policy_versions"
    __table_args__ = (
        UniqueConstraint("tenant_id", "id", name="uq_hrver_tenant_id"),
        UniqueConstraint("tenant_id", "policy_id", "id", name="uq_hrver_tenant_policy_id"),
        UniqueConstraint("tenant_id", "policy_id", "version_number", name="uq_hrver_number"),
        ForeignKeyConstraint(
            ["tenant_id", "policy_id"], [lfk("hr_policies.tenant_id"), lfk("hr_policies.id")], ondelete="CASCADE"
        ),
        ForeignKeyConstraint(["tenant_id", "uploaded_by"], [lfk("users.tenant_id"), lfk("users.id")]),
        ForeignKeyConstraint(["tenant_id", "approved_by"], [lfk("users.tenant_id"), lfk("users.id")]),
        Index("ix_hrver_status", "tenant_id", "status"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    policy_id: Mapped[int] = mapped_column(BigInteger)
    version_number: Mapped[str] = mapped_column(String(20))
    status: Mapped[enums.HrPolicyStatus] = mapped_column(
        enums.enum_column(enums.HrPolicyStatus, 20), default=enums.HrPolicyStatus.DRAFT, server_default="draft"
    )
    author: Mapped[str | None] = mapped_column(String(150), nullable=True)
    effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    original_filename: Mapped[str] = mapped_column(String(255))
    stored_filename: Mapped[str] = mapped_column(String(300))
    storage_path: Mapped[str] = mapped_column(String(500))  # relative to the hr-policy root; never sent to clients
    file_type: Mapped[str] = mapped_column(String(150))
    file_size_bytes: Mapped[int] = mapped_column(BigInteger)
    uploaded_by: Mapped[int] = mapped_column(BigInteger)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    approved_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    approval_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    publish_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)


class HrPolicyWorkflowHistory(LmsBase):
    __tablename__ = "hr_policy_workflow_history"
    __table_args__ = (
        ForeignKeyConstraint(
            ["tenant_id", "policy_version_id"],
            [lfk("hr_policy_versions.tenant_id"), lfk("hr_policy_versions.id")], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(["tenant_id", "actor_id"], [lfk("users.tenant_id"), lfk("users.id")]),
        Index("ix_hrhist_version", "tenant_id", "policy_version_id", "created_at"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    policy_version_id: Mapped[int] = mapped_column(BigInteger)
    action: Mapped[enums.HrPolicyAction] = mapped_column(enums.enum_column(enums.HrPolicyAction, 30))
    old_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    new_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_id: Mapped[int] = mapped_column(BigInteger)
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)


class HrPolicyAcknowledgement(LmsBase):
    """One row per user and version, made on first view. A new published version starts with none."""
    __tablename__ = "hr_policy_acknowledgements"
    __table_args__ = (
        UniqueConstraint("tenant_id", "policy_version_id", "user_id", name="uq_hrack"),
        ForeignKeyConstraint(
            ["tenant_id", "policy_version_id"],
            [lfk("hr_policy_versions.tenant_id"), lfk("hr_policy_versions.id")], ondelete="CASCADE",
        ),
        ForeignKeyConstraint(["tenant_id", "user_id"], [lfk("users.tenant_id"), lfk("users.id")]),
        Index("ix_hrack_user", "tenant_id", "user_id"),
        _SCHEMA,
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    tenant_id: Mapped[int] = mapped_column(ForeignKey(kfk("tenants.id")))
    policy_version_id: Mapped[int] = mapped_column(BigInteger)
    user_id: Mapped[int] = mapped_column(BigInteger)
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(500), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, **_ACTIVE)
