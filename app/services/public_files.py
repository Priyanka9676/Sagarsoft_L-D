"""Files a page shows before (or without) sign-in: course covers, module media, certificate and brand pictures. Plain
<img>/<video> tags cannot send an Authorization header, so these are served without one."""
import mimetypes
import uuid

from fastapi import HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from . import brand_images, branding, certificate_images, course_covers, module_media

# A stored file's name is never reused (a new upload gets a new name), so it can be cached for good.
_IMMUTABLE = {"Cache-Control": "public, max-age=31536000, immutable"}
_NOSNIFF = {"X-Content-Type-Options": "nosniff"}
# An SVG can carry script; opened on its own it must not be able to run any.
_SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"


def _file(path, not_found: str, headers: dict, media_type: str | None = None) -> FileResponse:
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, not_found)
    media_type = media_type or mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, headers=headers)


def _brand_file(path, headers: dict) -> FileResponse:
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image not found")
    media_type = brand_images.IMAGE_TYPES.get(path.suffix.lower())
    headers = {**headers, **_NOSNIFF}
    if media_type == "image/svg+xml":
        headers["Content-Security-Policy"] = _SVG_CSP
    return _file(path, "Image not found", headers, media_type)


def course_cover(filename: str) -> FileResponse:
    return _file(course_covers.cover_path(filename), "Cover image not found", _IMMUTABLE)


def module_media_file(filename: str) -> FileResponse:
    return _file(module_media.media_path(filename), "File not found", _IMMUTABLE)


def certificate_upload(filename: str) -> FileResponse:
    """An upload not saved on a template yet, for the editor's preview."""
    return _file(certificate_images.upload_path(filename), "Image not found", {**_IMMUTABLE, **_NOSNIFF})


def certificate_image(certificate_id: uuid.UUID, filename: str) -> FileResponse:
    """A picture of a certificate template, any of its versions (they share the certificate's folder)."""
    return _file(certificate_images.image_path(certificate_id, filename), "Image not found", {**_IMMUTABLE, **_NOSNIFF})


def brand_image(db: Session, brand_id: int, image: str) -> FileResponse:
    """One image of the brand. Fixed names, so a file may be replaced: cached for an hour only."""
    return _brand_file(branding.image_file(db, brand_id, image), {"Cache-Control": "public, max-age=3600"})


def brand_upload(filename: str) -> FileResponse:
    """An upload the Branding editor previews before the brand is saved."""
    return _brand_file(brand_images.path_of(filename), _IMMUTABLE)
