"""SCORM 1.2 package handling: safe ZIP extraction, imsmanifest.xml parsing, launch-file detection.

Never assume the launch file is index.html - the manifest says where it is (often in a sub-folder).
"""
import mimetypes
import posixpath
import re
import shutil
import tempfile
import uuid
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import BinaryIO
from urllib.parse import unquote, urlsplit

from defusedxml import ElementTree as SafeET
from defusedxml.common import DefusedXmlException
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..models import ScormPackage
from ..repositories import scorm as repo
from ..core.utils import utcnow

PACKAGE_ID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
XML_BASE = "{http://www.w3.org/XML/1998/namespace}base"
MB = 1024 * 1024

for _ext, _mime in ((".js", "text/javascript"), (".mjs", "text/javascript"), (".css", "text/css"), (".svg", "image/svg+xml"),
                    (".json", "application/json"), (".woff2", "font/woff2"), (".woff", "font/woff"), (".wasm", "application/wasm")):
    mimetypes.add_type(_mime, _ext)


class ScormError(ValueError):
    """The uploaded file is not an acceptable SCORM package (message is safe to show to the admin)."""


@dataclass
class ParsedPackage:
    package_id: str
    title: str
    version: str
    modules: list[dict]  # see _read_manifest; modules[0]["href"] is the package's overall launch_file
    size_bytes: int
    file_count: int


def packages_root() -> Path:
    root = Path(get_settings().scorm_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def package_dir(package_id: str) -> Path:
    if not PACKAGE_ID_RE.match(package_id):
        raise ScormError("Invalid package id")
    return packages_root() / package_id


def delete_package_files(package_id: str) -> None:
    try:
        shutil.rmtree(package_dir(package_id), ignore_errors=True)
    except ScormError:
        pass


# --------------------------------------------------------------------- upload
def process_upload(fileobj: BinaryIO, filename: str) -> ParsedPackage:
    """Validate, extract and inspect an uploaded SCORM ZIP. On any failure nothing is left on disk."""
    settings = get_settings()
    if not filename.lower().endswith(".zip"):
        raise ScormError("Only SCORM ZIP (.zip) files are allowed")

    with tempfile.TemporaryFile() as tmp:
        size = 0
        while chunk := fileobj.read(1 * MB):
            size += len(chunk)
            if size > settings.scorm_max_upload_mb * MB:
                raise ScormError(f"ZIP is larger than the {settings.scorm_max_upload_mb} MB upload limit")
            tmp.write(chunk)
        if size == 0:
            raise ScormError("The uploaded file is empty")
        tmp.seek(0)
        if not zipfile.is_zipfile(tmp):
            raise ScormError("The file is not a valid ZIP archive")
        tmp.seek(0)

        package_id = str(uuid.uuid4())
        dest = package_dir(package_id)
        try:
            with zipfile.ZipFile(tmp) as zf:
                total_bytes, file_count = _extract_safely(zf, dest)
            title, version, modules = _read_manifest(dest)
        except (zipfile.BadZipFile, OSError) as exc:
            shutil.rmtree(dest, ignore_errors=True)
            raise ScormError(f"Could not read the ZIP archive ({type(exc).__name__})") from exc
        except BaseException:
            shutil.rmtree(dest, ignore_errors=True)
            raise
    return ParsedPackage(package_id, title or Path(filename).stem, version, modules, total_bytes, file_count)


def _extract_safely(zf: zipfile.ZipFile, dest: Path) -> tuple[int, int]:
    settings = get_settings()
    infos = [i for i in zf.infolist() if not i.filename.startswith("__MACOSX/")]
    if len(infos) > settings.scorm_max_files:
        raise ScormError(f"ZIP contains too many files (limit {settings.scorm_max_files})")
    max_bytes = settings.scorm_max_extracted_mb * MB
    if sum(i.file_size for i in infos) > max_bytes:
        raise ScormError(f"Package is larger than {settings.scorm_max_extracted_mb} MB once extracted")

    dest.mkdir(parents=True, exist_ok=False)
    dest_resolved = dest.resolve()
    written = files = 0
    for info in infos:
        name = info.filename.replace("\\", "/")
        if name.endswith("/"):
            continue
        posix = PurePosixPath(name)
        if posix.is_absolute() or PureWindowsPath(name).drive or ".." in posix.parts:
            raise ScormError(f"Unsafe path in ZIP rejected: {info.filename!r}")
        if (info.external_attr >> 16) & 0o170000 == 0o120000:
            raise ScormError(f"Symbolic links are not allowed in SCORM packages: {info.filename!r}")
        target = (dest_resolved / posix).resolve()
        if dest_resolved not in target.parents:  # zip-slip guard, after resolving
            raise ScormError(f"Unsafe path in ZIP rejected: {info.filename!r}")
        target.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(info) as src, open(target, "wb") as out:
            while chunk := src.read(1 * MB):
                written += len(chunk)  # count real bytes: the declared sizes in a ZIP can lie
                if written > max_bytes:
                    raise ScormError(f"Package is larger than {settings.scorm_max_extracted_mb} MB once extracted")
                out.write(chunk)
        files += 1
    return written, files


# ------------------------------------------------------------------- manifest
def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def _children(el: ET.Element, name: str) -> list[ET.Element]:
    return [c for c in el if _local(c.tag) == name]


def _first(el: ET.Element | None, name: str) -> ET.Element | None:
    if el is None:
        return None
    found = _children(el, name)
    return found[0] if found else None


def _text(el: ET.Element | None) -> str:
    return (el.text or "").strip() if el is not None else ""


def _attr(el: ET.Element, name: str) -> str | None:
    """Attribute lookup that ignores XML namespaces (e.g. adlcp:scormtype)."""
    for key, value in el.attrib.items():
        if key.rsplit("}", 1)[-1].lower() == name:
            return value
    return None


def _find_manifest(dest: Path) -> Path:
    manifests = [p for p in dest.rglob("*") if p.is_file() and p.name.lower() == "imsmanifest.xml"]
    if not manifests:
        raise ScormError("imsmanifest.xml was not found - this is not a valid SCORM package")
    return min(manifests, key=lambda p: len(p.relative_to(dest).parts))  # the shallowest one


def _launchable_items(items: list[ET.Element]) -> list[ET.Element]:
    """Every <item> that launches something (has identifierref), depth-first in manifest order - so a
    package with one SCO per module (each its own <item>) yields all of them, not just the first."""
    found = []
    for item in items:
        if _attr(item, "identifierref"):
            found.append(item)
        else:
            found.extend(_launchable_items(_children(item, "item")))
    return found


def _resolve_href(resource: ET.Element, resources: ET.Element, manifest_path: Path, dest: Path, label: str) -> str:
    """Validates and resolves a <resource href="..."> into a path relative to the package root."""
    href = _attr(resource, "href") or ""
    if urlsplit(href).scheme in ("http", "https", "ftp") or href.startswith("//"):
        raise ScormError(f"The launch file for {label} must be inside the package, not an external URL")
    parts = urlsplit(href)
    file_part = unquote(parts.path)

    # xml:base on <resources> and <resource> prefix the href
    base = (resources.get(XML_BASE) or "") + (resource.get(XML_BASE) or "")
    manifest_dir = manifest_path.parent.relative_to(dest).as_posix()
    launch = posixpath.normpath(posixpath.join("" if manifest_dir == "." else manifest_dir, base, file_part))
    if launch.startswith("..") or posixpath.isabs(launch):
        raise ScormError(f"The launch file for {label} points outside the package")

    target = (dest / launch).resolve()
    if dest.resolve() not in target.parents or not target.is_file():
        raise ScormError(f"Launch file '{launch}' referenced by imsmanifest.xml ({label}) was not found in the package")

    suffix = ("?" + parts.query if parts.query else "") + ("#" + parts.fragment if parts.fragment else "")
    return launch + suffix


def _read_manifest(dest: Path) -> tuple[str, str, list[dict]]:
    """Returns (title, scorm_version, modules). `modules` is every launchable SCO in the manifest, in
    document order: [{"id": <resource identifier>, "title": <module title>, "href": <path in the package>}].
    A single-SCO package (the common case: one imsmanifest.xml item, e.g. one index.html at the root or in
    one sub-folder) always yields a list of exactly one module - callers that only ever used modules[0]
    keep working unchanged. A package with one SCO per module (its own index.html under each module's
    folder, each declared as its own <item>/<resource> in the manifest) now yields one entry per module,
    instead of only the first being detected.
    """
    manifest_path = _find_manifest(dest)
    try:
        root = SafeET.parse(str(manifest_path)).getroot()
    except (ET.ParseError, DefusedXmlException) as exc:
        raise ScormError("imsmanifest.xml is not valid XML") from exc
    if _local(root.tag) != "manifest":
        raise ScormError("imsmanifest.xml does not have a <manifest> root element")

    version = _scorm_version(root)
    organizations = _first(root, "organizations")
    resources = _first(root, "resources")
    if resources is None:
        raise ScormError("imsmanifest.xml has no <resources> section")

    organization = None
    if organizations is not None:
        orgs = _children(organizations, "organization")
        default_id = _attr(organizations, "default")
        organization = next((o for o in orgs if _attr(o, "identifier") == default_id), orgs[0] if orgs else None)
    title = _text(_first(organization, "title")) if organization is not None else ""

    by_id = {_attr(r, "identifier"): r for r in _children(resources, "resource")}
    items = _launchable_items(_children(organization, "item")) if organization is not None else []

    modules = []
    for n, item in enumerate(items, start=1):
        resource = by_id.get(_attr(item, "identifierref"))
        if resource is None or not _attr(resource, "href"):
            continue  # references a resource that isn't declared (or has no href): not launchable, skip it
        module_id = _attr(resource, "identifier") or _attr(item, "identifier") or f"module-{n}"
        module_title = _text(_first(item, "title")) or f"Module {n}"
        label = f"'{module_title}'"
        href = _resolve_href(resource, resources, manifest_path, dest, label)
        modules.append({"id": module_id, "title": module_title, "href": href})

    if not modules:  # no usable organization/items: fall back to the first SCO with a launch href
        resource = next(
            (r for r in by_id.values() if (_attr(r, "scormtype") or "").lower() == "sco" and _attr(r, "href")), None
        )
        if resource is None:
            raise ScormError("imsmanifest.xml does not reference a launchable SCO")
        module_id = _attr(resource, "identifier") or "module-1"
        href = _resolve_href(resource, resources, manifest_path, dest, "the course")
        modules.append({"id": module_id, "title": title or "Module 1", "href": href})
    return title, version, modules


def _scorm_version(root: ET.Element) -> str:
    schemaversion = _text(_first(_first(root, "metadata"), "schemaversion"))
    if re.search(r"2004|cam\s*1\.3|1\.3", schemaversion, re.I):
        raise ScormError("SCORM 2004 packages are not supported yet - please upload a SCORM 1.2 package")
    return "1.2"


# ---------------------------------------------------------------- persistence
def save_package(db: Session, parsed: ParsedPackage) -> ScormPackage:
    pkg = ScormPackage(
        id=parsed.package_id,
        title=parsed.title[:300],
        version=parsed.version,
        launch_file=parsed.modules[0]["href"][:600],  # kept for API/back-compat: the first (or only) module
        modules=parsed.modules,
        size_bytes=parsed.size_bytes,
        file_count=parsed.file_count,
    )
    repo.add(db, pkg)
    return pkg


def purge_orphans(db: Session, older_than_hours: int = 24) -> int:
    """Packages that were uploaded in the Add Course form or a module's own form, but never actually saved
    onto anything - a package attached to a module (not just a course directly) is just as "not orphaned"
    as one attached to a course, and deleting it anyway violates course_modules' own FK to it."""
    cutoff = utcnow() - timedelta(hours=older_than_hours)
    orphans = repo.orphans(db, cutoff)
    for pkg in orphans:
        delete_package_files(pkg.id)
        repo.delete(db, pkg)
    return len(orphans)
