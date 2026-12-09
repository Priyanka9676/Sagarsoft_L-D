"""/lms/certificate-templates: the certificate templates the tenant made in its LMS (Admin Panel > Certificate; Kanvas's
own templates are kept apart). Admin and HR make, change and list them (the list also fills the course form's
certificate template dropdown).
The pictures are served by the public routes the Kanvas page uses (/certificate-templates/<certificate_id>/images/<name>,
and /certificate-templates/uploads/<name> before the template is saved)."""
import uuid

from fastapi import APIRouter, Depends, File, Request, UploadFile, status

from ..schemas.certificates import CertificateTemplateIn, CertificateTemplateUpdate
from ..schemas.admin import (
    CertificateDefaultLogoOut, CertificateImageOut, CertificateSignatureOut, TenantCertificateTemplateOut,
)
from ..core.security import AuthContext, require_privilege
from ..services import certificate_templates as service

router = APIRouter(prefix="/certificate-templates", tags=["LMS Certificate Templates"])
manage = require_privilege("settings.manage")
# The course form picks a certificate template, so whoever edits courses may read the list.
read = require_privilege("settings.manage", "content.view", any_of=True)


@router.get("", response_model=list[TenantCertificateTemplateOut])
def list_templates(ctx: AuthContext = Depends(read)):
    return service.list_for(ctx)


@router.post("", response_model=TenantCertificateTemplateOut, status_code=status.HTTP_201_CREATED)
def create_template(body: CertificateTemplateIn, request: Request, ctx: AuthContext = Depends(manage)):
    return service.create(ctx, request, body)


@router.put("/{certificate_id}", response_model=TenantCertificateTemplateOut)
def update_template(certificate_id: uuid.UUID, body: CertificateTemplateUpdate, request: Request, ctx: AuthContext = Depends(manage)):
    """Edits a template by its certificate_id: saved as a new version (new `id`, same `certificateId`); see the service."""
    return service.update(ctx, request, certificate_id, body)


@router.get("/default-logo", response_model=CertificateDefaultLogoOut)
def default_logo(_: AuthContext = Depends(manage)):
    return service.default_logo()


@router.post("/default-logo", response_model=CertificateDefaultLogoOut, status_code=status.HTTP_201_CREATED)
def set_default_logo(request: Request, file: UploadFile = File(...), ctx: AuthContext = Depends(manage)):
    """The company logo every "Company Default" certificate draws."""
    return service.set_default_logo(ctx, request, file)


@router.delete("/default-logo", status_code=status.HTTP_204_NO_CONTENT)
def clear_default_logo(request: Request, ctx: AuthContext = Depends(manage)):
    service.clear_default_logo(ctx, request)


@router.post("/upload-image", response_model=CertificateImageOut, status_code=status.HTTP_201_CREATED)
def upload_image(file: UploadFile = File(...), _: AuthContext = Depends(manage)):
    """A logo or background picture, stored now; pass the returned `image` when saving the template."""
    return service.upload_image(file)


@router.post("/upload-signature", response_model=CertificateSignatureOut, status_code=status.HTTP_201_CREATED)
def upload_signature(file: UploadFile = File(...), _: AuthContext = Depends(manage)):
    """A signature picture, stored now; pass the returned `signatureImage` as a signature slot's `image` when saving."""
    return service.upload_signature(file)
