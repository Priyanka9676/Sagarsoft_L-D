"""SCORM delivery use cases. Launch (Bearer) puts two HttpOnly cookies scoped to /lms/content: the user's access token
(the same JWT the web app sends; the player is an iframe and cannot send an Authorization header) and which launch the
player shows (enrolment + package, or a preview). The player, every package file and the player's progress saves are
authorised from the access token, and EVERY such request re-checks user, tenant, enrolment, course assignment and
package ownership in the database. The access token is renewed on the way out once half its lifetime has passed, and
the player pings /session every few minutes, so a long lesson keeps its session while the account stays valid."""
from __future__ import annotations

import functools
import mimetypes
from dataclasses import dataclass
from urllib.parse import quote

from fastapi import BackgroundTasks, HTTPException, Request, Response, status
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..models import Course, ScormPackage, Enrollment, LmsUser
from . import (  # PACKAGE_ID_RE + registers the extra mime types
    scorm as kanvas_scorm, audit, file_storage, player_page, learning_progress as lp,
)
from .scorm_player import inject_api_bridge, player_template
from ..core.utils import utcnow
from ..core.enums import BatchStatus, EnrollmentStatus
from ..repositories import content as repo, learning as learning_repo
from ..repositories.scope import assigned_course, can_review, enrollment_batch, is_expired, own_enrollment
from ..schemas.learning import LaunchIn, LaunchOut, PreviewIn, ProgressIn
from ..core.security import (
    CONTENT_TOKEN_COOKIE, effective_privileges, LAUNCH_COOKIE, AuthContext, create_access_token, remaining_seconds, set_content_token_cookie,
    set_launch_cookie, user_from_token,
)
from .notifications import events as notification_events

_BASE_HEADERS = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin"}


# ------------------------------------------------------------------------------------------------ launch
def check_enrollment_open(db: Session, enrollment: Enrollment) -> None:
    """Enrolment active, batch (if any) approved and active, and not past the batch end date (a completed course too)."""
    batch = enrollment_batch(db, enrollment)
    if batch is not None and (not batch.is_active or batch.status != BatchStatus.SCHEDULED):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This course is not available")
    end_date, today = batch.end_date if batch else None, utcnow().date()
    if is_expired(enrollment.status, end_date, today):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This course has expired")
    if enrollment.status == EnrollmentStatus.COMPLETED and not can_review(enrollment.status, end_date, today):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The preview period for this course has ended")


def resolve_package(db: Session, course: Course, module_id: int | None) -> ScormPackage:
    if module_id is not None:
        mod = repo.active_module(db, course.id, module_id)
        if mod is None or not mod.scorm_package_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Module not found")
        pkg = repo.scorm_package(db, mod.scorm_package_id)
    else:
        pkgs = lp.course_packages(db, course)
        pkg = pkgs[0] if pkgs else None
    if pkg is None or not kanvas_scorm.PACKAGE_ID_RE.match(pkg.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This course has no launchable content")
    return pkg


_PREVIEW = "preview"  # the launch cookie of an authoring preview: no enrolment, nothing recorded


def _open_player(ctx: AuthContext, response: Response, selection: str) -> int:
    """Set the player's cookies: the caller's access token and the launch selection. Returns how long the player stays
    open without being used (the launch cookie's lifetime, in seconds)."""
    token, token_ttl = create_access_token(ctx.user_id, ctx.role_code, ctx.user.token_epoch, ctx.claims.get("sub") or str(ctx.user_id))
    set_content_token_cookie(response, token, token_ttl)
    ttl = get_settings().lms_launch_token_minutes * 60
    set_launch_cookie(response, selection, ttl)
    response.headers["Cache-Control"] = "no-store"
    return ttl


def launch(ctx: AuthContext, request: Request, response: Response, course_id: int, body: LaunchIn) -> LaunchOut:
    db = ctx.db
    enrollment = own_enrollment(db, ctx.user, body.enrollment_id)
    if enrollment is None or enrollment.course_id != course_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Enrollment not found")
    course = assigned_course(db, ctx.tenant_id, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    check_enrollment_open(db, enrollment)
    pkg = resolve_package(db, course, body.module_id)
    ttl = _open_player(ctx, response, f"{enrollment.id}:{pkg.id}")
    audit.record(
        db, request, action="course_launched", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="enrollment", entity_id=enrollment.id,
    )
    db.commit()
    return LaunchOut(player_url=f"/lms/content/{course.id}/player", expires_in=ttl)


def preview(ctx: AuthContext, request: Request, response: Response, course_id: int, body: PreviewIn) -> LaunchOut:
    """Authoring preview (LMS Content, `content.view`): plays a package of an assigned course WITHOUT an enrolment and
    without recording anything - the grant carries no enrolment and the player's saving is switched off."""
    db = ctx.db
    course = assigned_course(db, ctx.tenant_id, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    pkg = resolve_package(db, course, body.module_id)
    ttl = _open_player(ctx, response, f"{_PREVIEW}:{pkg.id}")
    return LaunchOut(player_url=f"/lms/content/{course.id}/player", expires_in=ttl)


# ------------------------------------------------------------------------------------- grant (cookie) auth
@dataclass
class Grant:
    user: LmsUser
    enrollment: Enrollment | None  # None for an authoring preview
    course: Course
    package: ScormPackage
    db: Session
    preview: bool = False
    renewed_token: tuple[str, int] | None = None  # (token, ttl) to send back when the cookie's is past half its life


def _selection(raw: str | None) -> tuple[int | None, str] | None:
    """(enrollment id or None for a preview, package id) from the launch cookie; None when missing or malformed."""
    head, _, package_id = (raw or "").partition(":")
    if not package_id or not kanvas_scorm.PACKAGE_ID_RE.match(package_id):
        return None
    if head == _PREVIEW:
        return None, package_id
    return (int(head), package_id) if head.isdigit() else None


def load_grant(db: Session, request: Request, course_id: int) -> Grant:
    """Authenticates the access-token cookie, then re-authorises the launch against the database on this request."""
    found = user_from_token(db, request.cookies.get(CONTENT_TOKEN_COOKIE))
    selection = _selection(request.cookies.get(LAUNCH_COOKIE))
    if found is None or selection is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Launch the course again")
    claims, user, _tenant, role = found
    enrollment_id, package_id = selection
    if enrollment_id is None:
        grant = _load_preview_grant(db, user, course_id, package_id)
    else:
        row = repo.grant_row(
            db, course_id=course_id, user_id=user.id, tenant_id=user.tenant_id, epoch=user.token_epoch,
            enrollment_id=enrollment_id, package_id=package_id,
        )
        if row is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Access to this content is not allowed")
        _, enrollment, course, pkg = row
        check_enrollment_open(db, enrollment)
        grant = Grant(user=user, enrollment=enrollment, course=course, package=pkg, db=db)
    if remaining_seconds(claims) < get_settings().lms_access_token_minutes * 30:  # past half its lifetime
        grant.renewed_token = create_access_token(user.id, role.code, user.token_epoch, claims["sub"])
    return grant


def _load_preview_grant(db: Session, user: LmsUser, course_id: int, package_id: str) -> Grant:
    """A preview has no enrolment; the `content.view` privilege, course assignment and package ownership are re-checked."""
    if "content.view" not in effective_privileges(db, user.tenant_id, user.role_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Access to this content is not allowed")
    row = repo.preview_grant_row(
        db, course_id=course_id, user_id=user.id, tenant_id=user.tenant_id, epoch=user.token_epoch, package_id=package_id
    )
    if row is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Access to this content is not allowed")
    _, course, pkg = row
    return Grant(user=user, enrollment=None, course=course, package=pkg, db=db, preview=True)


def _renewing(handler):
    """Puts a renewed access token (see Grant.renewed_token) on the response a player route answers with."""

    @functools.wraps(handler)
    def wrapper(grant: Grant, *args, **kwargs):
        response = handler(grant, *args, **kwargs)
        if grant.renewed_token is not None:
            set_content_token_cookie(response, *grant.renewed_token)
        return response

    return wrapper


@_renewing
def keep_alive(grant: Grant) -> Response:
    """The player's ping while it is open: the grant was re-checked on the way in; the answer renews the cookie."""
    return Response(status_code=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "no-store"})


def _frame_ancestors(grant: Grant) -> str:
    """Who may frame the player: this API, the origins in KANVAS_CORS_ORIGINS, and the learner's own tenant domain.
    CORS lets a tenant's domain call the API without listing it, so the iframe must accept it the same way or the
    browser refuses to draw the player on that domain. A host source without a scheme takes the page's scheme."""
    domain = repo.tenant_domain(grant.db, grant.user.tenant_id)
    return " ".join(["'self'", *get_settings().cors_origins, *([domain] if domain else [])])


# ------------------------------------------------------------------------------------------------ player
def _player_html(grant: Grant, module: dict, sco: str, multi: bool) -> str:
    row = None if grant.preview else lp.get_row(grant.db, grant.enrollment.id, grant.package.id, sco)
    path, rest = player_page.split_launch_href(module["href"])
    cid = grant.course.id
    # going through a completed course again must not touch the score and status it was completed with
    saves = not grant.preview and grant.enrollment.status != EnrollmentStatus.COMPLETED
    config = {
        "packageId": grant.package.id,
        "launchUrl": f"/lms/content/{cid}/files/{quote(path, safe='/')}{rest}",
        "studentId": f"user-{grant.user.id}",
        "studentName": grant.user.name[:120],
        # any truthy value switches saving on; the real grant is the HttpOnly cookie. A preview never saves.
        "launchToken": "cookie" if saves else "",
        "progressUrl": f"/lms/content/{cid}/progress?m={quote(sco)}" if saves else "",
        "saved": lp.to_player_dict(row) if row else None,
        # keep a browser-side copy of the latest state, used on the next launch if the server never received it
        "localBackup": saves,
        # remember how far down a long lesson the learner is (the bookmark only names the lesson) and scroll back there
        "resumeScroll": saves,
    }
    return player_page.render_player(
        player_template(), config=config, title=module["title"] or grant.course.name or "Course", course_id=cid, multi=multi
    )


def _menu_html(grant: Grant, modules: list[dict]) -> str:
    rows = {} if grant.preview else repo.progress_by_sco(grant.db, grant.enrollment.id, grant.package.id)
    items = []
    for mod in modules:
        r = rows.get(mod["id"])
        st = str(getattr(r.lesson_status, "value", r.lesson_status)) if r else "not started"
        items.append((mod["id"], mod["title"], st))
    return player_page.render_menu(grant.course.id, grant.course.name, items)


@_renewing
def player(grant: Grant, m: str | None) -> HTMLResponse:
    modules = lp.package_modules(grant.package)
    multi = len(modules) > 1
    if m is None and multi:
        html = _menu_html(grant, modules)
    else:
        module = next((x for x in modules if x["id"] == m), None) if m is not None else modules[0]
        if module is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Module not found")
        html = _player_html(grant, module, lp.sco_key(modules, module["id"]), multi)
    headers = {
        **_BASE_HEADERS, "Cache-Control": "no-store",
        "Content-Security-Policy": f"frame-ancestors {_frame_ancestors(grant)}",
    }
    return HTMLResponse(html, headers=headers)


# ------------------------------------------------------------------------------------------------- files
@_renewing
def package_file(grant: Grant, file_path: str) -> Response:
    target = file_storage.package_file_path(grant.package.id, file_path)  # None: missing, a directory or outside the package
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File not found")
    media_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    # frame-ancestors is checked against the WHOLE ancestor chain (SPA > player > this file), so 'self' alone would
    # block the content frame because the SPA origin is an ancestor too.
    headers = {**_BASE_HEADERS, "Cache-Control": "private, no-cache", "Content-Security-Policy": f"frame-ancestors {_frame_ancestors(grant)}"}
    if target.suffix.lower() in (".html", ".htm"):  # make the player's SCORM API visible to the page itself
        return Response(inject_api_bridge(target.read_bytes()), media_type=media_type, headers=headers)
    return FileResponse(target, media_type=media_type, headers=headers)


# ---------------------------------------------------------------------------------------------- progress
def save_and_evaluate(
    db: Session, user: LmsUser, enrollment_id: int, course: Course, package_id: str, sco_id: str, body: ProgressIn,
    background: BackgroundTasks,
) -> Enrollment:
    """Lock the enrolment, merge the values, recompute progress/completion and queue the completion mail.
    Does not commit: the caller does."""
    enrollment = learning_repo.lock_own_enrollment(db, user.tenant_id, user.id, enrollment_id)
    values = body.model_dump(exclude={"sco_id", "package_id"}, exclude_none=True)
    _, significant = lp.save_scorm_values(db, enrollment, package_id, sco_id, values)
    if significant:  # else only bookmark / time / localStorage moved: status, score and progress cannot have changed
        evaluate_and_notify(db, user, enrollment, course, background)
    return enrollment


def evaluate_and_notify(
    db: Session, user: LmsUser, enrollment: Enrollment, course: Course, background: BackgroundTasks
) -> lp.Evaluation:
    """Shared tail of every progress write: recompute progress/completion and, when that issued the certificate, queue
    the Certificate Issued notification."""
    result = lp.evaluate(db, enrollment, course, user)
    if result.certificate_is_new and result.certificate is not None:
        notification_events.certificate_issued(
            db, background, user=user, enrollment=enrollment, course=course, certificate=result.certificate
        )
    return result


def _progress_out(enrollment: Enrollment) -> dict:
    """What the player relays to the page after a save, so the page needs no separate GET to refresh."""
    return {"status": str(getattr(enrollment.status, "value", enrollment.status)), "progressPct": enrollment.progress_pct}


@_renewing
def save_progress(grant: Grant, request: Request, background: BackgroundTasks, body: ProgressIn, m: str) -> JSONResponse:
    """Called by the player iframe (auth: the access-token cookie; SameSite=Strict + JSON body + fetch-metadata check).
    Answers 200 when the save left every stored value as it was and 201 when something was written."""
    if request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Cross-site request refused")
    if grant.preview:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "A preview does not record progress")
    if grant.enrollment.status == EnrollmentStatus.COMPLETED:  # a player left open when the course was completed
        return JSONResponse(_progress_out(grant.enrollment), status_code=status.HTTP_200_OK)
    db = grant.db
    modules = lp.package_modules(grant.package)
    if len(modules) > 1 and not any(x["id"] == m for x in modules):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Module not found")
    sco_id = lp.sco_key(modules, m)
    values = body.model_dump(exclude={"sco_id", "package_id"}, exclude_none=True)
    row = lp.get_row(db, grant.enrollment.id, grant.package.id, sco_id)
    if lp.is_noop_save(row, values):
        return JSONResponse(_progress_out(grant.enrollment), status_code=status.HTTP_200_OK)  # identical to what is stored: no lock, no evaluate, no commit
    before = (lp.scorm_row_state(row), grant.enrollment.status, grant.enrollment.progress_pct)
    enrollment = save_and_evaluate(db, grant.user, grant.enrollment.id, grant.course, grant.package.id, sco_id, body, background)
    after_row = lp.get_row(db, enrollment.id, grant.package.id, sco_id)
    changed = before != (lp.scorm_row_state(after_row), enrollment.status, enrollment.progress_pct)
    db.commit()
    return JSONResponse(
        _progress_out(enrollment), status_code=status.HTTP_201_CREATED if changed else status.HTTP_200_OK
    )
