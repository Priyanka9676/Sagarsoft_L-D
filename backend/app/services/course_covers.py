"""Course cover image uploads: validate, store on disk, and serve back by id.

Mirrors the storage shape of services/scorm.py (a generated id under a root dir) but for a
single small image file instead of an extracted ZIP.
"""
import json
import re
import uuid
from pathlib import Path
from typing import BinaryIO

from ..core.config import get_settings

MB = 1024 * 1024
ALLOWED_EXTENSIONS = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
COVER_ID_RE = re.compile(r"^[0-9a-f]{32}\.(png|jpe?g|gif|webp)$")


class CoverImageError(ValueError):
    """The uploaded file is not an acceptable cover image (message is safe to show to the admin)."""


_SIGNATURES = {
    ".png": [b"\x89PNG\r\n\x1a\n"],
    ".jpg": [b"\xff\xd8\xff"],
    ".jpeg": [b"\xff\xd8\xff"],
    ".gif": [b"GIF87a", b"GIF89a"],
}


def _looks_like(ext: str, data: bytes) -> bool:
    """Does the file start with the magic bytes of the type its extension claims?"""
    if ext == ".webp":
        return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return any(data.startswith(sig) for sig in _SIGNATURES.get(ext, []))


def covers_root() -> Path:
    root = Path(get_settings().course_covers_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def read_valid_image(file: BinaryIO, filename: str) -> tuple[bytes, str]:
    """The upload's bytes and lower-case extension, once it has passed the type, size and content checks."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise CoverImageError("Only PNG, JPG, GIF, or WEBP images are allowed.")

    max_bytes = get_settings().course_cover_max_upload_mb * MB
    data = file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise CoverImageError(f"Image exceeds the {get_settings().course_cover_max_upload_mb} MB limit.")
    if not data:
        raise CoverImageError("The uploaded file is empty.")

    if not _looks_like(ext, data):
        raise CoverImageError("The file is not a valid image of that type.")
    return data, ext


def save_cover(file: BinaryIO, filename: str) -> str:
    """Validate + save an uploaded cover image. Returns the generated filename to store on the course."""
    data, ext = read_valid_image(file, filename)
    stored_name = f"{uuid.uuid4().hex}{ext}"
    (covers_root() / stored_name).write_bytes(data)
    return stored_name


def cover_path(stored_name: str) -> Path | None:
    if not COVER_ID_RE.match(stored_name):
        return None
    path = covers_root() / stored_name
    return path if path.is_file() else None


def default_logo_file() -> Path:
    """The tiny pointer file (beside the cover images) naming the image used wherever a template says "Company Default"."""
    return covers_root() / "default-certificate-logo.json"


def read_default_logo() -> str | None:
    """The stored name of the company default certificate logo, or None when none is set (or its image is gone)."""
    try:
        name = json.loads(default_logo_file().read_text("utf8")).get("logo")
    except (OSError, ValueError):
        return None
    return name if isinstance(name, str) and cover_path(name) else None
