"""Routes without sign-in: the liveness probe, the login page's branding, and files a page shows before (or without)
sign-in (plain <img>/<video> tags cannot send an Authorization header). Everything else is under /lms
(routers/__init__.py)."""
import uuid

from fastapi import APIRouter, Depends, Path, Query, Response
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..core.database import get_read_db
from ..schemas.branding import BrandOut
from ..services import branding, public_files as files

router = APIRouter()


@router.get("/health", tags=["Meta"], summary="Liveness probe (no auth)")
def liveness():
    return {"status": "ok"}


# ---- files
@router.get("/courses/covers/{filename}", tags=["Public files"])
def cover_file(filename: str):
    return files.course_cover(filename)


@router.get("/course-modules/media/{filename}", tags=["Public files"])
def module_media_file(filename: str):
    return files.module_media_file(filename)


@router.get("/certificate-templates/uploads/{filename}", tags=["Public files"])
def uploaded_certificate_image(filename: str):
    """An upload not saved on a template yet, for the editor's preview."""
    return files.certificate_upload(filename)


@router.get("/certificate-templates/{certificate_id}/images/{filename}", tags=["Public files"])
def certificate_image(certificate_id: uuid.UUID, filename: str):
    """A picture of a certificate template, any of its versions (they share the certificate's folder)."""
    return files.certificate_image(certificate_id, filename)


# ---- branding
@router.get("/api/brands/by-host", response_model=BrandOut, tags=["Branding"], summary="The login page's branding (no auth)")
def brand_by_host(
    response: Response,
    host: str = Query(min_length=1, max_length=255, description="The host the page is opened on"),
    db: Session = Depends(get_read_db),
):
    response.headers["Cache-Control"] = "no-store"  # a restyled login page must show on the next load
    return branding.get_for_host(db, host)


@router.get("/api/brands/{brand_id}", response_class=FileResponse, tags=["Branding"], summary="One image of the brand (no auth)")
def brand_image(
    brand_id: int = Path(ge=1),
    image: str = Query(min_length=1, max_length=255, description="The image's file name"),
    db: Session = Depends(get_read_db),
):
    return files.brand_image(db, brand_id, image)


@router.get("/brands/images/{filename}", tags=["Branding"])
def uploaded_brand_image(filename: str):
    """An upload the Branding editor previews before the brand is saved."""
    return files.brand_upload(filename)
