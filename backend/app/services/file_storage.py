"""Where LMS files live on disk, and the one rule that keeps every path inside its root.

Two roots: the extracted SCORM packages (`lms_content_path / <package id>`) and General Policy Documents
(`lms_hr_policy_path`). A relative path that is absolute, contains a NUL or a backslash, or resolves outside the
root (`../`, encoded traversal, symlinks) is refused: callers get `None`, never a path, never a reason.
"""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import BinaryIO

from ..core.config import get_settings


def _confined(root: Path, rel: str) -> Path | None:
    if "\x00" in rel or "\\" in rel or rel.startswith("/"):
        return None
    target = (root / rel).resolve()
    return target if root in target.parents else None


def package_file_path(package_id: str, rel: str) -> Path | None:
    """An existing file inside the package folder, or None (missing, a directory, or outside the folder)."""
    root = (get_settings().lms_content_path / package_id).resolve()
    target = _confined(root, rel)
    return target if target is not None and target.is_file() else None


def save_hr_policy_file(rel: str, source: BinaryIO) -> tuple[Path, int] | None:
    """Streams a policy document to disk (never wholly into memory). (path, size), or None when `rel` would leave
    the root."""
    target = _confined(get_settings().lms_hr_policy_path, rel)
    if target is None:
        return None
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("wb") as out:
        shutil.copyfileobj(source, out)
    return target, target.stat().st_size


def hr_policy_file_path(rel: str) -> Path | None:
    """An existing stored policy document, or None."""
    target = _confined(get_settings().lms_hr_policy_path, rel)
    return target if target is not None and target.is_file() else None


def remove_files(paths: list[Path]) -> None:
    for p in paths:
        p.unlink(missing_ok=True)
