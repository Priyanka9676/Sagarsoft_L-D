"""General Policy Documents (sql_change_scripts/01-12-2026/lms_hr_policy_tables.sql)."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import (
    BigInteger, Boolean, Date, DateTime, Float, ForeignKey, Index, String, Text, UniqueConstraint, text,
)
from sqlalchemy.orm import Mapped, mapped_column

from ..core.utils import utcnow
from ..core import enums
from ..core.database import AuditedBase


class HrPolicy(AuditedBase):
    """is_active False = removed (soft delete). department / location NULL = applies to all."""
    __tablename__ = "hr_policies"
    __table_args__ = (
        # Number and name are unique (ignoring case) among the ACTIVE policies: a removed policy frees both.
        Index(
            "ux_hrpol_active_number", text("lower(policy_number)"), unique=True,
            postgresql_where=text("is_active"), sqlite_where=text("is_active"),
        ),
        Index(
            "ux_hrpol_active_name", text("lower(policy_name)"), unique=True,
            postgresql_where=text("is_active"), sqlite_where=text("is_active"),
        ),
    )

    # autoincrement is explicit because SQLAlchemy stops assuming it for a column that is also part of a foreign key
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    policy_number: Mapped[str] = mapped_column(String(60))
    policy_name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    department: Mapped[str | None] = mapped_column(String(150), nullable=True)
    location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_mandatory: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    # Policies and versions point at each other, so these two keys are added after both tables exist (use_alter).
    current_version_id: Mapped[int | None] = mapped_column(  # latest upload
        ForeignKey("hr_policy_versions.id", name="fk_hrpol_current_version", use_alter=True), nullable=True
    )
    published_version_id: Mapped[int | None] = mapped_column(  # live
        ForeignKey("hr_policy_versions.id", name="fk_hrpol_published_version", use_alter=True), nullable=True
    )


class HrPolicyVersion(AuditedBase):
    """One uploaded file."""
    __tablename__ = "hr_policy_versions"
    __table_args__ = (
        UniqueConstraint("policy_id", "version_number", name="uq_hrver_number"),
        Index("ix_hrver_status", "status"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    policy_id: Mapped[int] = mapped_column(ForeignKey("hr_policies.id", ondelete="CASCADE"))
    version_number: Mapped[str] = mapped_column(String(20))
    status: Mapped[enums.HrPolicyStatus] = mapped_column(
        enums.enum_column(enums.HrPolicyStatus, 20), default=enums.HrPolicyStatus.DRAFT, server_default="draft"
    )
    author: Mapped[str | None] = mapped_column(String(150), nullable=True)
    effective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # A version has a document, a video, or both (at least one). Paths are relative to the hr-policy root and never
    # sent to clients.
    original_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    stored_filename: Mapped[str | None] = mapped_column(String(300), nullable=True)
    storage_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    file_type: Mapped[str | None] = mapped_column(String(150), nullable=True)
    file_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    video_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    video_stored_filename: Mapped[str | None] = mapped_column(String(300), nullable=True)
    video_storage_path: Mapped[str | None] = mapped_column(String(500), nullable=True)
    video_file_type: Mapped[str | None] = mapped_column(String(150), nullable=True)
    video_size_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Hybrid content written in the editor (HTML, pictures and videos embedded); shown to employees after DOMPurify
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    video_url: Mapped[str | None] = mapped_column(String(500), nullable=True)  # a YouTube / Vimeo / .mp4 link; used only when there is no video file
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    approved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approval_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    publish_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class HrPolicyWorkflowHistory(AuditedBase):
    __tablename__ = "hr_policy_workflow_history"
    __table_args__ = (Index("ix_hrhist_version", "policy_version_id", "created_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    policy_version_id: Mapped[int] = mapped_column(ForeignKey("hr_policy_versions.id", ondelete="CASCADE"))
    action: Mapped[enums.HrPolicyAction] = mapped_column(enums.enum_column(enums.HrPolicyAction, 30))
    old_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    new_status: Mapped[str | None] = mapped_column(String(20), nullable=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey("users.id"))


class HrPolicyAcknowledgement(AuditedBase):
    """One row per user and version, made on first view. A new published version starts with none."""
    __tablename__ = "hr_policy_acknowledgements"
    __table_args__ = (
        UniqueConstraint("policy_version_id", "user_id", name="uq_hrack"),
        Index("ix_hrack_user", "user_id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    policy_version_id: Mapped[int] = mapped_column(ForeignKey("hr_policy_versions.id", ondelete="CASCADE"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # the version's video: where this user stopped (seconds; only moves forward until the end has been reached once) and
    # when they first reached the end
    video_position: Mapped[float | None] = mapped_column(Float, nullable=True)
    video_watched_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(45), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(500), nullable=True)
