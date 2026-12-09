"""Tenant certificate templates (LMS Admin Panel > Certificate): a tenant makes and edits its own templates, and edits
the default template (what a course without a template of its own draws; it can't be deactivated).

Names are unique among the tenant's own active templates.
"""
from __future__ import annotations

import json
import uuid

from fastapi import HTTPException, Request, UploadFile, status
from sqlalchemy.exc import IntegrityError

from ..models import CertificateTemplate
from ..schemas.certificates import CertificateTemplateIn, CertificateTemplateOut, CertificateTemplateUpdate
from . import certificate_images, certificate_template_ref, certificate_usage, course_covers, audit
from ..repositories import certificate_templates as repo
from ..schemas.admin import (
    CertificateDefaultLogoOut, CertificateImageOut, CertificateSignatureOut, TenantCertificateTemplateOut,
)
from ..core.security import AuthContext
from .authoring import DEFAULT_CERTIFICATE_TEMPLATE


def _slots_with_urls(certificate_id, slots: list | None) -> list:
    """Signature slots with each stored signature image as its picture route (services/certificate_images.py)."""
    return [
        {**sl, "image": certificate_images.url_of(certificate_id, sl["image"])} if isinstance(sl, dict) and sl.get("image") else sl
        for sl in slots or []
    ]


def certificate_template_out(t: CertificateTemplate) -> CertificateTemplateOut:
    """The pictures are given as their routes; the editors send them back unchanged on a save."""
    def url(value: str | None) -> str | None:
        return certificate_images.url_of(t.certificate_id, value)

    return CertificateTemplateOut.model_validate(
        {
            "id": t.id,
            "certificate_id": t.certificate_id,
            "version": t.version or 1,
            "name": t.name,
            "logo": url(t.logo),
            "background_image": url(t.background_image),
            "colors": t.colors,
            "signatures": t.signatures,
            "status": t.status,
            "title_text": t.title_text,
            "intro_text": t.intro_text,
            "show_pass_score": t.show_pass_score,
            "signature_details": _slots_with_urls(t.certificate_id, t.signature_details),
            "layout": t.layout or "classic",
            # the default template has no tenant logo of its own: each certificate draws its tenant's brand logo there
            "tenant_logo": None if t.is_default else url(t.tenant_logo),
            "is_default": t.is_default is True,
        }
    )


def _used_by(ctx: AuthContext) -> dict[uuid.UUID, list[str]]:
    """Certificate id -> the tenant's courses that issue it."""
    return repo.course_names_by_certificate(ctx.db, ctx.tenant_id)


def _out(t: CertificateTemplate, used: dict[uuid.UUID, list[str]]) -> TenantCertificateTemplateOut:
    return TenantCertificateTemplateOut(
        **certificate_template_out(t).model_dump(),
        owner="kanvas" if t.tenant_id is None else "tenant",
        used_by=sorted(used.get(t.certificate_id, [])),
    )


def list_for(ctx: AuthContext) -> list[TenantCertificateTemplateOut]:
    """The templates this tenant saved (any status), and the default template every course without one of its own draws."""
    used = _used_by(ctx)
    return [_out(t, used) for t in repo.listed_for(ctx.db, ctx.tenant_id)]


def _own(ctx: AuthContext, certificate_id: uuid.UUID) -> CertificateTemplate:
    """The current version of one of the tenant's own templates, or of the default one, by its certificate_id."""
    template = certificate_template_ref.active_version(ctx.db, certificate_id)
    if template is None or not (template.tenant_id == ctx.tenant_id or template.is_default):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Certificate template not found")
    return template


def _taken(ctx: AuthContext, name: str) -> bool:
    """Whether one of this tenant's own active templates already has this name, in any case."""
    return certificate_template_ref.name_taken(ctx.db, name, ctx.tenant_id)


def create(ctx: AuthContext, request: Request | None, body: CertificateTemplateIn) -> TenantCertificateTemplateOut:
    name = body.name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a template name")
    if name.lower() == DEFAULT_CERTIFICATE_TEMPLATE.lower():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That name is kept for courses without a template. Use a different name.")
    conflict = HTTPException(status.HTTP_409_CONFLICT, f"A certificate template named '{name}' already exists. Use a different name.")
    if _taken(ctx, name):
        raise conflict
    # a new template is a new certificate: its own certificate_id (generated here and sent to the database), version 1;
    # generated first, as its pictures move into that certificate's folder
    certificate_id = uuid.uuid4()
    values = certificate_images.stored_changes(certificate_id, {**body.model_dump(), "name": name})
    template = CertificateTemplate(
        **values, certificate_id=certificate_id, version=1, tenant_id=ctx.tenant_id, is_tenant_creation=True,
    )
    repo.add(ctx.db, template)
    try:
        ctx.db.flush()
    except IntegrityError:  # made at the same moment by someone else
        ctx.db.rollback()
        raise conflict
    audit.record(
        ctx.db, request, action="certificate_template_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="certificate_template", entity_id=template.id, details={"name": name},
    )
    ctx.db.commit()
    return _out(template, _used_by(ctx))


def update(ctx: AuthContext, request: Request | None, certificate_id: uuid.UUID, body: CertificateTemplateUpdate) -> TenantCertificateTemplateOut:
    """Changes one of the tenant's own templates, named by its certificate_id. The change is saved as a NEW version (new
    id, version + 1; the old one is switched off): the tenant's courses hold the certificate_id, so they issue the new design
    without being touched, and certificates already issued keep the version they were given. The template can be renamed.
    A switch of status alone changes the row in place; deactivating asks why, as on the Kanvas page."""
    template = _own(ctx, certificate_id)  # only an active template of the tenant's own can be edited
    deactivating = body.status == "Inactive" and template.status == "Active"
    reason = (body.reason or "").strip()
    if deactivating:
        certificate_usage.block_if_in_use(ctx.db, template)
    if deactivating and len(reason) < 3:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Please give a reason for deactivating this template")
    changes = body.model_dump(exclude_unset=True, exclude={"reason"})
    old_name = template.name
    if changes.get("name") is not None:
        changes["name"] = certificate_template_ref.checked_new_name(ctx.db, template, changes["name"])
    else:
        changes.pop("name", None)  # a name sent as null keeps the name
    changes = certificate_images.stored_changes(template.certificate_id, changes)
    previous_id = template.id
    template = certificate_template_ref.apply_update(ctx.db, template, set(body.model_fields_set), changes)
    audit.record(
        ctx.db, request, action="certificate_template_deactivated" if deactivating else "certificate_template_updated",
        tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code, entity_type="certificate_template",
        entity_id=template.id,
        details={
            "name": template.name,
            **({"renamedFrom": old_name} if template.name != old_name else {}),
            **({"previousId": previous_id, "version": template.version} if template.id != previous_id else {}),
            **({"reason": reason} if deactivating else {}),
        },
    )
    ctx.db.commit()
    return _out(template, _used_by(ctx))


def upload_image(upload: UploadFile) -> CertificateImageOut:
    """Validates and stores a logo or background picture now, as on the Kanvas page. The returned URL is sent back as
    that field on the save, which moves the picture into the certificate's folder (services/certificate_images.py)."""
    try:
        return CertificateImageOut(image=certificate_images.save(upload.file, upload.filename or ""))
    except course_covers.CoverImageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))


def upload_signature(upload: UploadFile) -> CertificateSignatureOut:
    """Validates and stores a signature picture now; send the URL as a signature slot's `image` when saving."""
    try:
        return CertificateSignatureOut(signature_image=certificate_images.save(upload.file, upload.filename or ""))
    except course_covers.CoverImageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))


def default_logo() -> CertificateDefaultLogoOut:
    """The company default logo every "Company Default" template draws (None: the built-in logo)."""
    return CertificateDefaultLogoOut(logo=course_covers.read_default_logo())


def _audit_default_logo(ctx: AuthContext, request: Request | None, action: str) -> None:
    audit.record(
        ctx.db, request, action=action, tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="certificate_template",
    )
    ctx.db.commit()


def set_default_logo(ctx: AuthContext, request: Request | None, upload: UploadFile) -> CertificateDefaultLogoOut:
    """Stores the company logo that every "Company Default" certificate draws."""
    try:
        stored = course_covers.save_cover(upload.file, upload.filename or "")
    except course_covers.CoverImageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))
    course_covers.default_logo_file().write_text(json.dumps({"logo": stored}), "utf8")
    _audit_default_logo(ctx, request, "certificate_default_logo_changed")
    return default_logo()


def clear_default_logo(ctx: AuthContext, request: Request | None) -> None:
    course_covers.default_logo_file().unlink(missing_ok=True)
    _audit_default_logo(ctx, request, "certificate_default_logo_removed")
