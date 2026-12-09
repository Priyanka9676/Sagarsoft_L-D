"""Certificate template pictures (logo, tenant logo, background, signatures), kept like brand images (brand_images.py).

A template's pictures are files in <certificate_templates_dir>/<certificate_id>/. Every version of a template shares
its certificate_id, so all of them read from the one folder and editing a template never moves a file. Each version
row stores the plain file names it uses, so versions can show different pictures side by side. Nothing is deleted
from a certificate's folder: an older version, and the certificates issued under it, may still use a picture the
current version has replaced.

An upload comes before the template is saved (a new template has no folder yet), so it first waits in
<certificate_templates_dir>/uploads/, served at /certificate-templates/uploads/<file> for the editor's preview.
Saving the template moves it into the certificate's folder. The editors are given
/certificate-templates/<certificate_id>/images/<file> for a saved picture (services/certificate_templates.py certificate_template_out) and
send it back unchanged on a save; `stored_value` turns either URL back into the file name the row stores.

Pictures are checked like course covers (course_covers.read_valid_image).
"""
import os
import re
import shutil
import uuid
from pathlib import Path
from typing import BinaryIO

from fastapi import HTTPException, status

from ..core.config import get_settings
from .course_covers import COVER_ID_RE, read_valid_image

UPLOAD_PREFIX = "/certificate-templates/uploads/"
_URL_PREFIX = "/certificate-templates/"
_IMAGE_URL_RE = re.compile(r"^/certificate-templates/([0-9a-f-]{36})/images/([^/]+)$")
# The body fields that hold one picture. `logo` may instead hold text: "Company Default" or a typed logo.
IMAGE_FIELDS = ("logo", "background_image", "tenant_logo")
LOGO_TEXT_MAX = 80  # the logo column's size; the body allows more because it also carries picture URLs

_GONE = "This image is no longer available. Upload it again."
_NOT_OURS = "An image must be one uploaded for this certificate."


class CertificateImageError(ValueError):
    """A picture value a template can't take; the message is shown as is."""


def _root() -> Path:
    return Path(get_settings().certificate_templates_dir).resolve()


def uploads_root() -> Path:
    root = _root() / "uploads"
    root.mkdir(parents=True, exist_ok=True)
    return root


def certificate_root(certificate_id: uuid.UUID) -> Path:
    return _root() / str(certificate_id)


def save(file: BinaryIO, filename: str) -> str:
    """Validate + store an upload; returns its preview URL, to send back on the template's save. Raises
    course_covers.CoverImageError."""
    data, ext = read_valid_image(file, filename)
    name = f"{uuid.uuid4().hex}{ext}"
    (uploads_root() / name).write_bytes(data)
    return f"{UPLOAD_PREFIX}{name}"


def upload_path(name: str) -> Path | None:
    """A waiting upload, for its preview."""
    if not COVER_ID_RE.match(name):
        return None
    path = uploads_root() / name
    return path if path.is_file() else None


def image_path(certificate_id: uuid.UUID, name: str) -> Path | None:
    """One of a certificate's pictures."""
    if not COVER_ID_RE.match(name):
        return None
    path = certificate_root(certificate_id) / name
    return path if path.is_file() else None


def url_of(certificate_id: uuid.UUID | None, value: str | None) -> str | None:
    """A stored file name as its picture route; anything else (None, "Company Default", a typed logo) as is."""
    if certificate_id is not None and isinstance(value, str) and COVER_ID_RE.match(value):
        return f"{_URL_PREFIX}{certificate_id}/images/{value}"
    return value


def stored_value(certificate_id: uuid.UUID, value, *, text_allowed: bool = False):
    """What a template of `certificate_id` stores for a picture the editor sent:
    - an upload (its preview URL) moves into the certificate's folder;
    - one of the certificate's own pictures (its URL, or its file name) is kept;
    - another certificate's picture (a template started from another one) is copied into this folder;
    - None (no picture) is kept, and so is text when `text_allowed` (the logo).
    Raises CertificateImageError."""
    if not value:
        return value
    if not isinstance(value, str):
        raise CertificateImageError(_NOT_OURS)
    if value.startswith(UPLOAD_PREFIX):
        return _adopt(certificate_id, value[len(UPLOAD_PREFIX):])
    m = _IMAGE_URL_RE.match(value)
    if m is not None and COVER_ID_RE.match(m[2]):
        if m[1] == str(certificate_id):
            # Not checked on disk: a save that keeps a picture as it was must not fail because its file is missing.
            return m[2]
        return _copy(m[1], certificate_id, m[2])
    if COVER_ID_RE.match(value):
        return value
    if text_allowed and not value.startswith(_URL_PREFIX):
        if len(value) > LOGO_TEXT_MAX:
            raise CertificateImageError(f"The logo text can be at most {LOGO_TEXT_MAX} characters.")
        return value
    raise CertificateImageError(_NOT_OURS)


def stored_changes(certificate_id: uuid.UUID, changes: dict) -> dict:
    """A template body's fields with every picture in it turned into what the row stores (stored_value). Raises a 422."""
    out = dict(changes)
    try:
        for field in IMAGE_FIELDS:
            if field in out:
                out[field] = stored_value(certificate_id, out[field], text_allowed=field == "logo")
        if out.get("signature_details") is not None:
            out["signature_details"] = [
                {**slot, "image": stored_value(certificate_id, slot.get("image"))} if isinstance(slot, dict) and slot.get("image") else slot
                for slot in out["signature_details"]
            ]
    except CertificateImageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))
    return out


def _adopt(certificate_id: uuid.UUID, name: str) -> str:
    if not COVER_ID_RE.match(name):
        raise CertificateImageError(_GONE)
    target = certificate_root(certificate_id) / name
    source = upload_path(name)
    if source is not None:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, target)
    if not target.is_file():  # the same upload may be on two fields: then it has moved already
        raise CertificateImageError(_GONE)
    return name


def _copy(source_id: str, certificate_id: uuid.UUID, name: str) -> str:
    try:
        source = image_path(uuid.UUID(source_id), name)
    except ValueError:
        source = None
    if source is None:
        raise CertificateImageError(_GONE)
    target = certificate_root(certificate_id) / name
    if not target.is_file():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    return name
