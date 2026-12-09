"""Brand images (logo, tab icon, sign-in picture) uploaded on the Branding page: checked like course covers.

A brand's images are files in <branding_dir>/<brand id>/ (served by GET /api/brands/{id}?image=<name>, see routers/public.py),
and the brand stores the plain file name. An upload comes before the brand is saved (a new brand has no id yet), so it
first waits in <branding_dir>/uploads/, served at /brands/images/<file> for the editor's preview; saving the brand moves
it into the brand's folder.

The Branding page is given `/api/brands/{id}?image=<name>` for a stored image (services/branding.py brand_admin_out) and sends
it back unchanged on a save. An http(s) address is stored and given as is.

Each image has its own formats, file size limit and pixel size (RULES); the Branding page shows the same rules on its
upload tiles. The pixel size is read from the file (PNG, JPEG, WebP, ICO); an SVG logo is drawn to fit, so it has none.
"""
import os
import re
import struct
import uuid
from pathlib import Path
from typing import BinaryIO, NamedTuple

from ..core.config import get_settings

MB = 1024 * 1024
KB = 1024
URL_PREFIX = "/brands/images/"  # a fresh upload, not on a brand yet
NAME_RE = re.compile(r"^[0-9a-f]{32}\.(png|jpe?g|gif|webp|svg|ico)$")  # our uploads; other files in a brand's folder were put there by hand
STORED_URL_RE = re.compile(r"^/api/brands/([1-9][0-9]*)\?image=(.+)$")
# A brand's images (logo, hero image, favicon...) are files in <branding_dir>/<brand id>/.
IMAGE_TYPES = {
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
    ".svg": "image/svg+xml", ".ico": "image/x-icon",
}
BRAND_IMAGE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|gif|webp|svg|ico)$", re.IGNORECASE)  # a plain file name


class BrandImageError(ValueError):
    """An image value a brand can't take; the message is shown as is."""


class Rule(NamedTuple):
    label: str  # as it reads in a message: "The logo must be ..."
    extensions: tuple[str, ...]
    max_bytes: int
    max_text: str  # the limit as it reads in a message: "1 MB", "250 KB"
    formats: str  # "a PNG, SVG or WebP image"
    size: tuple[int, int]  # the exact width x height in pixels


RULES: dict[str, Rule] = {
    # 600 x 160 is shown fitted into 240 x 64 (the same 15:4 shape) at the top of the login page and the menu
    "logo": Rule("logo", (".png", ".svg", ".webp"), 1 * MB, "1 MB", "a PNG, SVG or WebP image", (600, 160)),
    "favicon": Rule("favicon", (".ico", ".png"), 250 * KB, "250 KB", "an ICO or PNG image", (32, 32)),
    "hero": Rule("login hero image", (".jpg", ".jpeg", ".png", ".webp"), 2 * MB, "2 MB", "a JPG, PNG or WebP image", (1920, 1080)),
}


def _sizes(ext: str, data: bytes) -> list[tuple[int, int]]:
    """The pixel sizes in the image (an ICO can hold several); [] when they can't be read."""
    try:
        if ext == ".png":
            return [struct.unpack(">II", data[16:24])] if data[12:16] == b"IHDR" else []
        if ext in (".jpg", ".jpeg"):
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    return []
                marker = data[i + 1]
                length = struct.unpack(">H", data[i + 2 : i + 4])[0]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                    return [(w, h)]
                i += 2 + length
            return []
        if ext == ".webp":
            chunk = data[12:16]
            if chunk == b"VP8X":
                w = int.from_bytes(data[24:27], "little") + 1
                h = int.from_bytes(data[27:30], "little") + 1
                return [(w, h)]
            if chunk == b"VP8L":
                bits = int.from_bytes(data[21:25], "little")
                return [((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1)]
            if chunk == b"VP8 ":
                w, h = struct.unpack("<HH", data[26:30])
                return [(w & 0x3FFF, h & 0x3FFF)]
            return []
        if ext == ".ico":
            count = struct.unpack("<H", data[4:6])[0]
            return [(data[6 + 16 * n] or 256, data[7 + 16 * n] or 256) for n in range(count) if 8 + 16 * n <= len(data)]
    except (struct.error, IndexError):
        return []
    return []

_MAGIC = {".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff", ".ico": b"\x00\x00\x01\x00"}
# An SVG: optional XML declaration, comments and doctype, then the <svg> element.
_SVG_START = re.compile(rb"^\s*(<\?xml[^>]*\?>\s*)?(<!--.*?-->\s*|<!doctype[^>]*>\s*)*<svg[\s/>]", re.IGNORECASE | re.DOTALL)
# What would make an SVG run code when opened on its own (it is also served with a sandboxing CSP).
_SVG_ACTIVE = re.compile(rb"<script|javascript:|\son[a-z]+\s*=|<foreignobject", re.IGNORECASE)


def _is_type(ext: str, data: bytes) -> bool:
    """Do the bytes really hold an image of the type the extension claims?"""
    if ext == ".webp":
        return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if ext == ".svg":
        return bool(_SVG_START.match(data.removeprefix(b"\xef\xbb\xbf")))
    return data.startswith(_MAGIC[ext])


def read_valid(file: BinaryIO, filename: str, kind: str) -> tuple[bytes, str]:
    """The upload's bytes and lower-case extension, once they pass the rules of that image. Raises BrandImageError."""
    rule = RULES[kind]
    ext = Path(filename or "").suffix.lower()
    if ext not in rule.extensions:
        raise BrandImageError(f"The {rule.label} must be {rule.formats}.")
    data = file.read(rule.max_bytes + 1)
    if len(data) > rule.max_bytes:
        raise BrandImageError(f"The {rule.label} is larger than {rule.max_text}.")
    if not data:
        raise BrandImageError("The file is empty.")
    if not _is_type(ext, data):
        raise BrandImageError(f"This file is not a valid {ext[1:].upper()} image.")
    if ext == ".svg" and _SVG_ACTIVE.search(data):
        raise BrandImageError("SVG files with scripts or event handlers are not allowed.")
    if ext != ".svg":
        w, h = rule.size
        sizes = _sizes(ext, data)
        if (w, h) not in sizes:
            found = f" This one is {sizes[0][0]} × {sizes[0][1]} px." if sizes else ""
            raise BrandImageError(f"The {rule.label} must be {w} × {h} px.{found}")
    return data, ext


def _root() -> Path:
    return Path(get_settings().branding_dir).resolve()


def uploads_root() -> Path:
    root = _root() / "uploads"
    root.mkdir(parents=True, exist_ok=True)
    return root


def brand_root(brand_id: int) -> Path:
    return _root() / str(brand_id)


def save(file: BinaryIO, filename: str, kind: str) -> str:
    """Validate (the rules of `kind`) + store an upload; returns its preview path, to save on the brand. Raises
    BrandImageError."""
    data, ext = read_valid(file, filename, kind)
    name = f"{uuid.uuid4().hex}{ext}"
    (uploads_root() / name).write_bytes(data)
    return f"{URL_PREFIX}{name}"


def path_of(name: str) -> Path | None:
    """A waiting upload, for its preview."""
    if not NAME_RE.match(name):
        return None
    path = uploads_root() / name
    return path if path.is_file() else None


def stored_value(brand_id: int, url: str | None) -> str | None:
    """What brand `brand_id` stores for a value the Branding page sent. A waiting upload is moved into the brand's folder."""
    if url is None or url.startswith(("http://", "https://")):
        return url
    if url.startswith(URL_PREFIX):
        return _adopt(brand_id, url[len(URL_PREFIX):])
    m = STORED_URL_RE.match(url)
    if m is None or int(m[1]) != brand_id or not BRAND_IMAGE_NAME_RE.match(m[2]):
        raise BrandImageError("must be an uploaded image or an http(s) address")
    return m[2]


def _adopt(brand_id: int, name: str) -> str:
    target = brand_root(brand_id) / name
    source = path_of(name)
    if source is not None:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, target)
    if not (NAME_RE.match(name) and target.is_file()):  # the same upload may be on two fields: then it has moved already
        raise BrandImageError("This image is no longer available. Upload it again.")
    return name


def delete(brand_id: int, name: str | None) -> None:
    """Remove one of our uploads from the brand's folder; files put there by hand are left alone."""
    if name and NAME_RE.match(name):
        (brand_root(brand_id) / name).unlink(missing_ok=True)
