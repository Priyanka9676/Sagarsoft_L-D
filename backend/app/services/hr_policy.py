"""General Policy Documents use cases: authoring, the review workflow, reading and acknowledgement. Commits its own work.

    draft --submit--> pending_review --approve--> approved --publish--> published --archive--> archived
      ^--------------------reject (comment required)
Publishing also archives the version that was live. Acknowledgements belong to a version, so a newly published one is
pending for everybody again."""
from __future__ import annotations

import mimetypes
import re
import uuid
from datetime import date
from pathlib import Path

from fastapi import HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse

from ..core.config import get_settings
from ..core.utils import utcnow, filter_value
from ..core.enums import HrPolicyAction, HrPolicyStatus
from ..models import HrPolicy, HrPolicyVersion, HrPolicyWorkflowHistory
from ..repositories import hr_policy as repo
from ..schemas.common import PageParams, paged
from ..schemas.hr_policy import (
    AdminPolicyRow, HistoryOut, MyPolicyRow, PolicyDetailOut, PolicyFiltersOut, PolicyUpdateIn, PolicyViewOut,
    VersionOut,
)
from ..core.security import AuthContext
from . import departments as department_list, file_storage, module_media

ALLOWED_EXT = ("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx")
PREVIEWABLE_EXT = ("pdf", "docx", "pptx")  # the types the web app can draw in the browser
CONTENT_MAX = 200_000  # characters of written content
VIDEO_EXT = ("mp4", "webm", "mov", "m4v", "ogv")  # what a browser's video player can play


# ------------------------------------------------------------------------------------------------ helpers
def _invalid(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, message)


def _conflict(message: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, message)


def _not_found(what: str = "Policy") -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, f"{what} not found")


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


def _date(value: str | None, label: str) -> date | None:
    value = _clean(value)
    if value is None:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise _invalid(f"{label} is not a valid date")


def _extension(name: str) -> str:
    return name.rsplit(".", 1)[-1].lower() if "." in name else ""


def _given(upload: UploadFile | None) -> UploadFile | None:
    """The upload, or None when the form field was left empty."""
    return upload if upload is not None and upload.filename else None


def _check_upload(upload: UploadFile, allowed: tuple[str, ...], unsupported: str, limit_mb: int, what: str) -> UploadFile:
    if _extension(upload.filename or "") not in allowed:
        raise _invalid(unsupported)
    size = upload.file.seek(0, 2)
    upload.file.seek(0)
    if not size:
        raise _invalid(f"The uploaded {what} is empty.")
    if size > limit_mb * 1024 * 1024:
        raise _invalid(f"The {what} is larger than the {limit_mb} MB limit.")
    return upload


def _check_link(value: str | None) -> str | None:
    """A video link: http(s) only (it is shown to employees), no spaces, and not absurdly long."""
    link = _clean(value)
    if link is None:
        return None
    if re.search(r"\s", link):
        raise _invalid("The video link cannot contain spaces.")
    if not re.match(r"https?://[^/\s]+", link, re.IGNORECASE):
        raise _invalid("The video link must start with https://")
    if len(link) > 500:
        raise _invalid("The video link is too long.")
    return link


def _check_content(value: str | None) -> str | None:
    """Written content: None when it is empty (an editor with nothing in it still holds <p></p>); otherwise it must have
    some text or a picture / video / link, and not be absurdly long."""
    html = (value or "").strip()
    if len(html) > CONTENT_MAX:
        raise _invalid("The content is too long.")
    text = re.sub(r"\s+", "", re.sub(r"&nbsp;", " ", re.sub(r"<[^>]*>", " ", html)))
    if not text and not re.search(r"<(img|video|iframe|a)\b", html, re.IGNORECASE):
        return None
    return html


def _check_files(
    document: UploadFile | None, video: UploadFile | None, video_url: str | None, content: str | None, missing: str
) -> tuple[UploadFile | None, UploadFile | None, str | None, str | None]:
    """A version needs a document, a video (a file, or a link when there is no file), written content, or any of them."""
    document, video, link, content = _given(document), _given(video), _check_link(video_url), _check_content(content)
    if video is not None:
        link = None  # the file wins, as on a Course Content video module
    if document is None and video is None and link is None and content is None:
        raise _invalid(missing)
    settings = get_settings()
    if document is not None:
        _check_upload(
            document, ALLOWED_EXT, "Unsupported file type. Allowed: PDF, Word, Excel, PowerPoint.",
            settings.lms_hr_policy_max_upload_mb, "document",
        )
    if video is not None:
        _check_upload(
            video, VIDEO_EXT, "Unsupported video type. Allowed: MP4, WebM, MOV, M4V, OGV.",
            settings.lms_hr_policy_max_video_mb, "video",
        )
    return document, video, link, content


def _dates(effective_date: str | None, expiry_date: str | None) -> tuple[date | None, date | None]:
    effective, expiry = _date(effective_date, "Effective Date"), _date(expiry_date, "Expiry Date")
    if effective and expiry and expiry < effective:
        raise _invalid("Expiry Date cannot be before the Effective Date.")
    return effective, expiry


def _safe_name(name: str) -> str:
    """An ASCII file name that keeps the (already checked) extension, even when nothing else of it survives."""
    stem, ext = Path(name.replace("\\", "/")).name.rsplit(".", 1)
    stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._") or "document"
    return f"{stem[:90]}.{ext.lower()}"


def _require_unused(ctx: AuthContext, *, number: str | None, name: str, exclude_id: int | None = None) -> None:
    """409 when another ACTIVE policy has the number or the name (call under the identity lock)."""
    clashes = repo.active_clashes(ctx.db, number=number, name=name, exclude_id=exclude_id)
    if number is not None and any(n.lower() == number.lower() for n, _ in clashes):
        raise _conflict("That Policy Number is already in use.")
    if clashes:
        raise _conflict("That Policy Name is already in use.")


def _write(upload: UploadFile, policy_id: int, number: str, written: list[Path]) -> tuple[str, str, str, str, int]:
    """Writes one upload under <policy id>/<version number>/. (name, stored name, relative path, mime type, size)."""
    name = _safe_name(upload.filename or "")
    stored = f"{uuid.uuid4().hex}_{name}"
    rel = f"{policy_id}/{number}/{stored}"  # policy ids are unique
    saved = file_storage.save_hr_policy_file(rel, upload.file)
    if saved is None:
        raise _invalid("Invalid file name")
    path, size = saved
    written.append(path)
    mime = mimetypes.guess_type(name)[0] or upload.content_type or "application/octet-stream"
    return name, stored, rel, mime[:150], size


def _store_version(
    ctx: AuthContext, policy_id: int, number: str, document: UploadFile | None, video: UploadFile | None,
    video_url: str | None, content: str | None, *, author: str | None, effective_date: date | None, expiry_date: date | None,
    written: list[Path],
) -> HrPolicyVersion:
    """Writes the files under <policy id>/<version number>/ and inserts its draft version. `written` collects them so the
    caller can remove them if the transaction fails."""
    row = HrPolicyVersion(
        policy_id=policy_id, version_number=number, status=HrPolicyStatus.DRAFT, author=author,
        effective_date=effective_date, expiry_date=expiry_date, video_url=video_url, content=content, uploaded_by=ctx.user_id,
        created_by=ctx.user_id, modified_by=ctx.user_id,
    )
    if document is not None:
        (row.original_filename, row.stored_filename, row.storage_path, row.file_type,
         row.file_size_bytes) = _write(document, policy_id, number, written)
    if video is not None:
        (row.video_filename, row.video_stored_filename, row.video_storage_path, row.video_file_type,
         row.video_size_bytes) = _write(video, policy_id, number, written)
    repo.add(ctx.db, row)
    ctx.db.flush()
    return row


def _history(
    ctx: AuthContext, version_id: int, action: HrPolicyAction, old: HrPolicyStatus | None = None,
    new: HrPolicyStatus | None = None, comment: str | None = None,
) -> None:
    repo.add_history(
        ctx.db,
        HrPolicyWorkflowHistory(
            policy_version_id=version_id, action=action,
            old_status=old.value if old else None, new_status=new.value if new else None, comment=comment,
            actor_id=ctx.user_id, created_by=ctx.user_id, modified_by=ctx.user_id,
        ),
    )


def _touch(ctx: AuthContext, policy: HrPolicy) -> None:
    """The admin list is ordered by the policy's last change, which includes changes to its versions."""
    policy.modified_at, policy.modified_by = utcnow(), ctx.user_id


def _paged(db, stmt, p: PageParams, build) -> dict:
    """One statement for a page. A page past the end (rows removed since it was shown) falls back to the last one."""
    rows, total = repo.page(db, stmt, p.page_size, p.offset)
    if not rows and p.page > 1:
        total = repo.count(db, stmt)
        if total:
            p.page = (total - 1) // p.page_size + 1
            rows, total = repo.page(db, stmt, p.page_size, p.offset)
        else:
            p.page = 1
    return paged([build(r) for r in rows], total, p)


# ------------------------------------------------------------------------------------------------ admin
def admin_list(
    ctx: AuthContext, p: PageParams, *, q: str | None, category: str | None, department: str | None,
    location: str | None, policy_status: HrPolicyStatus | None, mandatory_only: bool, include_deleted: bool,
) -> dict:
    stmt = repo.admin_list_select(
        q=_clean(q), category=_clean(category), department=_clean(department), location=_clean(location),
        status=policy_status, mandatory_only=mandatory_only, include_deleted=include_deleted,
    )

    def build(r) -> AdminPolicyRow:
        policy: HrPolicy = r.HrPolicy
        return AdminPolicyRow(
            id=policy.id, policy_number=policy.policy_number, policy_name=policy.policy_name, category=policy.category,
            department=policy.department, location=policy.location, is_mandatory=policy.is_mandatory,
            is_active=policy.is_active, version_id=r.version_id, version_number=r.version_number, status=r.status,
            effective_date=r.effective_date, file_name=r.original_filename,
            video_name=r.video_filename, video_url=r.video_url, has_content=bool(r.content),
        )

    return _paged(ctx.db, stmt, p, build)


def filters(ctx: AuthContext) -> PolicyFiltersOut:
    """The locations of the users, the departments, and which departments each location has people in. Spellings that
    differ only in case count as one, as they do when a policy is matched to a user."""
    departments = department_list.by_lower_name(ctx.db)
    locations: dict[str, str] = {}
    by_location: dict[str, set[str]] = {}
    for location, department in sorted(repo.user_places(ctx.db), key=lambda r: (r[0] or "", r[1] or "")):
        if location:
            locations.setdefault(location.lower(), location)
            found = by_location.setdefault(location.lower(), set())
            if department and department.lower() in departments:
                found.add(department.lower())
    return PolicyFiltersOut(
        locations=[locations[key] for key in sorted(locations)],
        departments=list(departments.values()),
        departments_by_location={
            locations[key]: [departments[d] for d in departments if d in by_location[key]] for key in sorted(locations)
        },
    )


def detail(ctx: AuthContext, policy_id: int) -> PolicyDetailOut:
    policy = repo.policy(ctx.db, policy_id)
    if policy is None:
        raise _not_found()
    versions = repo.versions(ctx.db, policy.id)
    history: dict[int, list[HistoryOut]] = {}
    for h, actor_name in repo.history(ctx.db, [v.id for v in versions]):
        history.setdefault(h.policy_version_id, []).append(HistoryOut(
            action=h.action, actor_name=actor_name, at=h.created_at, old_status=h.old_status,
            new_status=h.new_status, comment=h.comment,
        ))
    return PolicyDetailOut(
        id=policy.id, policy_number=policy.policy_number, policy_name=policy.policy_name, category=policy.category,
        department=policy.department, location=policy.location, description=policy.description,
        is_mandatory=policy.is_mandatory, is_active=policy.is_active, current_version_id=policy.current_version_id,
        published_version_id=policy.published_version_id,
        versions=[
            VersionOut(
                id=v.id, version_number=v.version_number, status=v.status, author=v.author,
                effective_date=v.effective_date, expiry_date=v.expiry_date, file_name=v.original_filename,
                file_size_bytes=v.file_size_bytes, video_name=v.video_filename,
                video_size_bytes=v.video_size_bytes, video_url=v.video_url, content=v.content, uploaded_at=v.uploaded_at, approval_date=v.approval_date,
                publish_date=v.publish_date, rejection_reason=v.rejection_reason, history=history.get(v.id, []),
            )
            for v in versions
        ],
    )


def create(
    ctx: AuthContext, *, policy_number: str, policy_name: str, category: str | None, department: str | None,
    location: str | None, description: str | None, is_mandatory: bool, author: str | None, effective_date: str | None,
    expiry_date: str | None, document: UploadFile | None,
    video: UploadFile | None = None, video_url: str | None = None,
    content: str | None = None,
) -> PolicyDetailOut:
    db = ctx.db
    number, name = policy_number.strip(), policy_name.strip()
    if not number or not name:
        raise _invalid("Policy Number and Policy Name are required.")
    document, video, video_url, content = _check_files(
        document, video, video_url, content, "A policy document, video or written content is required."
    )
    effective, expiry = _dates(effective_date, expiry_date)

    department = department_list.checked(db, filter_value(department))
    repo.lock_policy_identity(db)
    _require_unused(ctx, number=number, name=name)
    written: list[Path] = []
    try:
        policy = HrPolicy(
            policy_number=number, policy_name=name, category=_clean(category),
            department=department, location=filter_value(location), description=_clean(description),
            is_mandatory=is_mandatory, created_by=ctx.user_id, modified_by=ctx.user_id,
        )
        repo.add(db, policy)
        db.flush()
        version = _store_version(
            ctx, policy.id, "1.0", document, video, video_url, content, author=_clean(author), effective_date=effective,
            expiry_date=expiry, written=written,
        )
        policy.current_version_id = version.id
        _history(ctx, version.id, HrPolicyAction.CREATED, new=HrPolicyStatus.DRAFT)
        db.commit()
    except Exception:
        db.rollback()
        file_storage.remove_files(written)
        raise
    return detail(ctx, policy.id)


def update(ctx: AuthContext, policy_id: int, body: PolicyUpdateIn) -> PolicyDetailOut:
    """Details only: the number never changes, and a new audience applies to the live version immediately."""
    name = body.policy_name.strip()
    if not name:
        raise _invalid("Policy Name is required.")
    repo.lock_policy_identity(ctx.db)
    policy = repo.policy(ctx.db, policy_id, lock=True)
    if policy is None:
        raise _not_found()
    if policy.is_active and name.lower() != policy.policy_name.lower():
        _require_unused(ctx, number=None, name=name, exclude_id=policy.id)
    policy.policy_name, policy.category = name, _clean(body.category)
    policy.department = department_list.checked(ctx.db, filter_value(body.department), policy.department)
    policy.location = filter_value(body.location)
    policy.description, policy.is_mandatory = _clean(body.description), body.is_mandatory
    _touch(ctx, policy)
    ctx.db.commit()
    return detail(ctx, policy.id)


def new_version(
    ctx: AuthContext, policy_id: int, *, author: str | None, effective_date: str | None, expiry_date: str | None,
    document: UploadFile | None, video: UploadFile | None = None, video_url: str | None = None,
    content: str | None = None,
) -> PolicyDetailOut:
    """A new draft with the next whole number. The published version stays live until this one is published."""
    db = ctx.db
    document, video, video_url, content = _check_files(
        document, video, video_url, content, "A replacement document, video or written content is required."
    )
    effective, expiry = _dates(effective_date, expiry_date)
    policy = repo.policy(db, policy_id, lock=True)  # the lock keeps two uploads off the same number
    if policy is None:
        raise _not_found()
    latest = repo.latest_version_number(db, policy.id)
    number = f"{float(latest) + 1:.1f}" if latest else "1.0"
    written: list[Path] = []
    try:
        version = _store_version(
            ctx, policy.id, number, document, video, video_url, content, author=_clean(author), effective_date=effective,
            expiry_date=expiry, written=written,
        )
        policy.current_version_id = version.id
        _touch(ctx, policy)
        _history(ctx, version.id, HrPolicyAction.CREATED, new=HrPolicyStatus.DRAFT)
        db.commit()
    except Exception:
        db.rollback()
        file_storage.remove_files(written)
        raise
    return detail(ctx, policy.id)


def set_removed(ctx: AuthContext, policy_id: int, *, removed: bool) -> PolicyDetailOut:
    """Soft delete / restore. Versions, files and acknowledgements are kept either way. A removed policy frees its
    number and name, so restoring it needs both to be unused still."""
    if not removed:
        repo.lock_policy_identity(ctx.db)
    policy = repo.policy(ctx.db, policy_id, lock=True)
    if policy is None:
        raise _not_found()
    if not removed and not policy.is_active:
        _require_unused(ctx, number=policy.policy_number, name=policy.policy_name, exclude_id=policy.id)
    policy.is_active = not removed
    _touch(ctx, policy)
    if policy.current_version_id is not None:
        _history(ctx, policy.current_version_id, HrPolicyAction.SOFT_DELETED if removed else HrPolicyAction.RESTORED)
    ctx.db.commit()
    return detail(ctx, policy.id)


# ------------------------------------------------------------------------------------------------ workflow
def _transition(ctx: AuthContext, version_id: int, required: HrPolicyStatus, message: str):
    """(version, policy), both locked, with the version in `required` state."""
    row = repo.version_with_policy(ctx.db, version_id, lock=True)
    if row is None:
        raise _not_found("Policy version")
    version, policy = row
    if version.status != required:
        raise _conflict(message)
    return version, policy


def _move(
    ctx: AuthContext, version: HrPolicyVersion, new: HrPolicyStatus, action: HrPolicyAction, comment: str | None = None
) -> None:
    _history(ctx, version.id, action, version.status, new, comment)
    version.status, version.modified_by = new, ctx.user_id


def _finish(ctx: AuthContext, policy_id: int) -> PolicyDetailOut:
    ctx.db.commit()
    return detail(ctx, policy_id)


def submit(ctx: AuthContext, version_id: int) -> PolicyDetailOut:
    version, policy = _transition(
        ctx, version_id, HrPolicyStatus.DRAFT, "Only a Draft version can be submitted for review."
    )
    _move(ctx, version, HrPolicyStatus.PENDING_REVIEW, HrPolicyAction.SUBMITTED)
    return _finish(ctx, policy.id)


def approve(ctx: AuthContext, version_id: int) -> PolicyDetailOut:
    version, policy = _transition(
        ctx, version_id, HrPolicyStatus.PENDING_REVIEW, "Only a version Pending Review can be approved."
    )
    _move(ctx, version, HrPolicyStatus.APPROVED, HrPolicyAction.APPROVED)
    version.approved_by, version.approval_date = ctx.user_id, utcnow()
    return _finish(ctx, policy.id)


def reject(ctx: AuthContext, version_id: int, comment: str) -> PolicyDetailOut:
    version, policy = _transition(
        ctx, version_id, HrPolicyStatus.PENDING_REVIEW, "Only a version Pending Review can be rejected."
    )
    comment = comment.strip()
    if not comment:
        raise _invalid("A comment is required to reject a version.")
    _move(ctx, version, HrPolicyStatus.DRAFT, HrPolicyAction.REJECTED, comment)
    version.rejection_reason = comment
    return _finish(ctx, policy.id)


def publish(ctx: AuthContext, version_id: int) -> PolicyDetailOut:
    version, policy = _transition(
        ctx, version_id, HrPolicyStatus.APPROVED, "Only an Approved version can be published."
    )
    live_id = policy.published_version_id
    if live_id is not None and live_id != version.id:
        live = repo.version(ctx.db, live_id)
        if live is not None and live.status == HrPolicyStatus.PUBLISHED:
            _move(ctx, live, HrPolicyStatus.ARCHIVED, HrPolicyAction.ARCHIVED)
    _move(ctx, version, HrPolicyStatus.PUBLISHED, HrPolicyAction.PUBLISHED)
    version.publish_date = utcnow()
    policy.published_version_id = version.id
    _touch(ctx, policy)
    return _finish(ctx, policy.id)


def archive(ctx: AuthContext, version_id: int) -> PolicyDetailOut:
    version, policy = _transition(
        ctx, version_id, HrPolicyStatus.PUBLISHED, "Only a Published version can be archived."
    )
    _move(ctx, version, HrPolicyStatus.ARCHIVED, HrPolicyAction.ARCHIVED)
    if policy.published_version_id == version.id:
        policy.published_version_id = None
        _touch(ctx, policy)
    return _finish(ctx, policy.id)


# ------------------------------------------------------------------------------------------------ files
def upload_media(upload: UploadFile, kind: str) -> dict:
    """A picture or video for the content editor's Insert menu. Stored with the Course Content media (and served from
    there); the editor puts the returned name's address in the content."""
    if kind not in ("image", "video"):
        raise _invalid("Only pictures and videos can be added to written content.")
    try:
        return {"media": module_media.save_media(upload.file, upload.filename or "", kind)}
    except module_media.ModuleMediaError as exc:
        raise _invalid(str(exc))


def _file_response(version: HrPolicyVersion, *, as_attachment: bool, video: bool = False) -> FileResponse:
    """The version's document, or its video."""
    if video:
        rel, name, mime = version.video_storage_path, version.video_filename, version.video_file_type
    else:
        rel, name, mime = version.storage_path, version.original_filename, version.file_type
    target = file_storage.hr_policy_file_path(rel) if rel and name and mime else None
    if target is None:
        raise _not_found("Video" if video else "Document")
    inline = video or _extension(name) in PREVIEWABLE_EXT
    return FileResponse(
        target, media_type=mime, filename=name,
        content_disposition_type="inline" if inline and not as_attachment else "attachment",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"},
    )


def admin_file(ctx: AuthContext, version_id: int, *, download: bool, video: bool = False) -> FileResponse:
    version = repo.version(ctx.db, version_id)
    if version is None:
        raise _not_found("Policy version")
    return _file_response(version, as_attachment=download, video=video)


def published_file(ctx: AuthContext, version_id: int, *, video: bool = False) -> FileResponse:
    row = repo.version_with_policy(ctx.db, version_id, published_only=True, reader=ctx.user)
    if row is None:
        raise _not_found("Policy version")
    return _file_response(row[0], as_attachment=False, video=video)


# ------------------------------------------------------------------------------------------------ acknowledgement
def my_policies(ctx: AuthContext, p: PageParams, *, q: str | None) -> dict:
    stmt = repo.my_policies_select(ctx.user, q=_clean(q))
    return _paged(ctx.db, stmt, p, MyPolicyRow.model_validate)


def my_pending(ctx: AuthContext) -> list[MyPolicyRow]:
    stmt = repo.my_policies_select(ctx.user, pending_only=True)
    return [MyPolicyRow.model_validate(r) for r in repo.rows(ctx.db, stmt)]


def open_policy(ctx: AuthContext, version_id: int) -> PolicyViewOut:
    """Records the first view; acknowledging is only possible after it."""
    row = repo.version_with_policy(ctx.db, version_id, published_only=True, reader=ctx.user)
    if row is None:
        raise _not_found("Policy version")
    version, policy = row
    viewed_at, acknowledged_at, video_position, video_watched_at = repo.mark_viewed(
        ctx.db, version.id, ctx.user_id, utcnow()
    )
    out = PolicyViewOut(
        version_id=version.id, version_number=version.version_number, policy_number=policy.policy_number,
        policy_name=policy.policy_name, is_mandatory=policy.is_mandatory, file_name=version.original_filename,
        video_name=version.video_filename, video_url=version.video_url, content=version.content,
        video_position=video_position or 0, video_watched=video_watched_at is not None,
        viewed_at=viewed_at, acknowledged_at=acknowledged_at,
    )
    ctx.db.commit()
    return out


def save_video_progress(ctx: AuthContext, version_id: int, position: float, watched: bool) -> None:
    """Where the reader has got to in the video of a published version that applies to them."""
    if repo.version_with_policy(ctx.db, version_id, published_only=True, reader=ctx.user) is None:
        raise _not_found("Policy version")
    if not repo.save_video_progress(ctx.db, version_id, ctx.user_id, position, watched, utcnow()):
        raise _conflict("Please open the policy first.")
    ctx.db.commit()


def acknowledge(ctx: AuthContext, request: Request, version_id: int, confirm: bool) -> dict:
    row = repo.version_and_my_ack(ctx.db, version_id, ctx.user)
    if row is None:
        raise _not_found("Policy version")
    if row.viewed_at is None:
        raise _conflict("Please open and review the document before acknowledging it.")
    if row.acknowledged_at is not None:
        raise _conflict("You have already acknowledged this version.")
    if not confirm:
        raise _invalid("Please confirm you have read and understood the policy.")
    ip = request.client.host[:45] if request.client else None
    agent = request.headers.get("user-agent", "")[:500] or None
    if not repo.acknowledge(ctx.db, version_id, ctx.user_id, utcnow(), ip, agent):
        raise _conflict("You have already acknowledged this version.")
    ctx.db.commit()
    return {"message": "Acknowledged. Thank you."}
