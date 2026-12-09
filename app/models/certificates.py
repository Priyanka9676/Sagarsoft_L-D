"""Certificate templates: the design an issued certificate is drawn with (issued certificates: models/learning.py)."""
from __future__ import annotations

import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from ..core.database import Base


class CertificateTemplate(Base):
    """A named certificate design an admin can assign to a course (LMS Content > Certificate Templates tab)."""

    __tablename__ = "certificate_templates"
    # One row per (certificate, version). Which version is current (is_active) and that active names are unique are kept
    # by the code (certificate_template_ref.new_version), not by an index.
    __table_args__ = (UniqueConstraint("certificate_id", "version", name="certificate_templates_certificate_id_version_key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # Shared by every version of one template: editing a template adds a row (new id, version + 1) with the same
    # certificate_id and switches the old row's is_active off. Courses point at the certificate_id; an issued certificate
    # keeps the id (primary key) of the version it was issued under.
    certificate_id: Mapped[uuid.UUID] = mapped_column(Uuid, default=uuid.uuid4)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    # Names are unique among the active versions only (checked in code: certificate_template_ref.checked_new_name).
    name: Mapped[str] = mapped_column(String(80))
    logo: Mapped[str] = mapped_column(String(80), default="Company Default")
    # Optional uploaded picture filling the certificate background (stored like a course cover image).
    background_image: Mapped[str | None] = mapped_column(String(80), nullable=True)
    colors: Mapped[list[str]] = mapped_column(JSON, default=list)
    signatures: Mapped[list[str]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(10), default="Active")
    title_text: Mapped[str] = mapped_column(String(120), default="CERTIFICATE OF COMPLETION", server_default="CERTIFICATE OF COMPLETION")
    intro_text: Mapped[str] = mapped_column(String(200), default="This is to certify that", server_default="This is to certify that")
    show_pass_score: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # [{"enabled": bool, "title": str, "name": str, "image": str | None}, ...] - the two signature slots; `signatures` keeps just
    # the enabled titles so the certificate renderer and older clients keep working.
    signature_details: Mapped[list[dict]] = mapped_column(JSON, default=list, server_default="[]")
    # The certificate's design: classic (double border), modern (corner waves and a seal) or elegant (gold frame, laurels).
    layout: Mapped[str] = mapped_column(String(12), default="classic", server_default="classic")
    # The top-right logo (an image stored like a course cover); NULL: no logo is drawn there. (The default template never has one: it draws each tenant's brand logo, kan.brands.logo_url.)
    tenant_logo: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # Who owns it. NULL: a Kanvas template (the Certificates page), which every tenant's courses may use. A tenant id:
    # that tenant made it in its LMS (Admin Panel > Certificate); only that tenant (and the Kanvas Certificates page,
    # which lists and edits every template) sees it, and only its courses pick it. Names are unique among the active
    # templates of one owner (one tenant's, or the Kanvas ones), not across owners.
    tenant_id: Mapped[int | None] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True, index=True)
    # True: saved from a tenant's own LMS (Admin Panel > Certificate). The tenant's Certificate page lists only these
    # (of its own tenant); Kanvas-made templates are False.
    is_tenant_creation: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # False: hidden from the template lists (the Kanvas Certificates page, a tenant's Certificate page and the course
    # form's template choices) and no longer editable: it is a replaced version, kept for the certificates issued under it.
    # Rows that courses or certificates already point at keep resolving by id.
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # True on the one template the course forms pre-select in their Certificate Template dropdown. Set in the database
    # (at most one row, see sql_change_scripts/18-11-2026); nothing in the API changes it.
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
