"""Course module media attachments (image/video/document), mirroring services/course_covers.py's shape
but for the wider set of file types a module's Content Type can call for."""
import re
import uuid
from pathlib import Path
from typing import BinaryIO

from ..core.config import get_settings

MB = 1024 * 1024

# Which extensions a module's Content Type accepts. "hybrid" (text + an attachment) accepts any of them.
ALLOWED_EXTENSIONS: dict[str, tuple[str, ...]] = {
    "image": (".png", ".jpg", ".jpeg", ".gif", ".webp"),
    "video": (".mp4", ".webm", ".mov", ".ogg"),
    "document": (".pdf", ".doc", ".docx", ".ppt", ".pptx"),
}
_ALL_EXTENSIONS = {ext for exts in ALLOWED_EXTENSIONS.values() for ext in exts}
MEDIA_ID_RE = re.compile(r"^[0-9a-f]{32}\.(png|jpe?g|gif|webp|mp4|webm|mov|ogg|pdf|docx?|pptx?)$")


_ZIP = b"PK"
_OLE = bytes([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])


def _looks_like(ext: str, d: bytes) -> bool:
    """Does the file start with the magic bytes of the type its extension claims? (Names and MIME types can be faked.)"""
    if ext == ".png":
        return d.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return d.startswith(b"\xff\xd8\xff")
    if ext == ".gif":
        return d.startswith(b"GIF8")
    if ext == ".webp":
        return d[:4] == b"RIFF" and d[8:12] == b"WEBP"
    if ext == ".pdf":
        return d.startswith(b"%PDF")
    if ext in (".docx", ".pptx"):
        return d.startswith(_ZIP)
    if ext in (".doc", ".ppt"):
        return d.startswith(_OLE)
    if ext in (".mp4", ".mov"):
        return d[4:8] in (b"ftyp", b"moov", b"mdat", b"free", b"wide")
    if ext == ".webm":
        return d.startswith(b"\x1a\x45\xdf\xa3")
    if ext == ".ogg":
        return d.startswith(b"OggS")
    return False


class ModuleMediaError(ValueError):
    """The uploaded file is not an acceptable module attachment (message is safe to show to the admin)."""


def media_root() -> Path:
    root = Path(get_settings().module_media_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def save_media(file: BinaryIO, filename: str, kind: str) -> str:
    """Validate + save an uploaded module attachment. `kind` is the module's Content Type (image/video/
    document/hybrid - "hybrid" accepts any of the three). Returns the generated filename to store on the
    module."""
    allowed = _ALL_EXTENSIONS if kind == "hybrid" else ALLOWED_EXTENSIONS.get(kind)
    if not allowed:
        raise ModuleMediaError(f"Modules of type '{kind}' don't take a file attachment.")

    ext = Path(filename or "").suffix.lower()
    if ext not in allowed:
        allowed_list = ", ".join(sorted(allowed))
        raise ModuleMediaError(f"That file type isn't allowed for a {kind} module. Allowed: {allowed_list}")

    max_bytes = get_settings().module_media_max_upload_mb * MB
    data = file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ModuleMediaError(f"File exceeds the {get_settings().module_media_max_upload_mb} MB limit.")
    if not data:
        raise ModuleMediaError("The uploaded file is empty.")

    if not _looks_like(ext, data[:16]):
        raise ModuleMediaError(f"The file does not look like a real {ext} file.")

    stored_name = f"{uuid.uuid4().hex}{ext}"
    (media_root() / stored_name).write_bytes(data)
    return stored_name


def media_path(stored_name: str) -> Path | None:
    if not MEDIA_ID_RE.match(stored_name):
        return None
    path = media_root() / stored_name
    return path if path.is_file() else None


def delete_media(stored_name: str | None) -> None:
    if not stored_name or not MEDIA_ID_RE.match(stored_name):
        return
    (media_root() / stored_name).unlink(missing_ok=True)
