"""Tenant course authoring: a tenant user creates and edits (and deactivates) its own course, modules and quiz
questions. No approval flow; platform courses and other tenants' courses are never touched."""
from __future__ import annotations

import uuid

from fastapi import BackgroundTasks, HTTPException, Request, UploadFile
from sqlalchemy.exc import IntegrityError

from ..core.constants import CATEGORY_TYPES, COURSE_LEVELS, DELIVERY_MODES
from ..models import Course, CourseModule, QuizQuestion
from ..schemas.courses import CourseIn, CourseModuleUpdate, CourseUpdate, QuizQuestionUpdate
from . import certificate_template_ref, course_covers, module_media, scorm as scorm_service, audit, course_search
from ..core.utils import utcnow
from ..repositories import authoring as repo, certificate_templates as template_repo
from ..schemas.authoring import TenantCourseOut, TenantModuleIn, TenantQuizQuestionIn
from ..core.security import AuthContext
from .notifications import events as notification_events

DEFAULT_CERTIFICATE_TEMPLATE = "Default (no template)"  # a course without a template of its own


def options(ctx: AuthContext) -> dict:
    """The course form's choices: the categories, and the certificate templates a tenant course can use: the active ones
    this tenant made in its Admin Panel > Certificate (is_tenant_creation, its own tenant_id), straight from the database.
    Kanvas's templates, the default included, are not offered."""
    rows = template_repo.course_form_options(ctx.db, ctx.tenant_id)
    return {
        "category_types": list(CATEGORY_TYPES),
        "certificate_template_options": [
            {"id": template_id, "certificate_id": certificate_id, "name": name, "is_default": is_default}
            for template_id, certificate_id, name, is_default in rows
        ],
        "levels": list(COURSE_LEVELS),
        "delivery_modes": list(DELIVERY_MODES),
        **course_search.tag_suggestions(ctx),
    }


def _certificate_template(ctx: AuthContext, certificate_id: uuid.UUID | None, current_id: uuid.UUID | None = None) -> uuid.UUID | None:
    """The certificate_id of the template a tenant course may use: an active one of the tenant's own, or the one it already
    has (kept even when that template was deactivated since, or is a Kanvas template or the default it was given before
    templates were kept apart). Anything else is refused, the default included: a tenant does not pick it, a course that
    names no template is given it. The request names it by certificate_id (its current version is the one that is drawn).
    None: the request names no template."""
    template = certificate_template_ref.requested(ctx.db, certificate_id)
    if template is None:
        return None
    if template.certificate_id == current_id:
        return template.certificate_id
    own = template.tenant_id == ctx.tenant_id and template.is_tenant_creation
    if not own or template.status != "Active":
        raise HTTPException(422, "That certificate template is not available. Please pick one from the list.")
    return template.certificate_id


def upload_cover(upload: UploadFile) -> dict:
    """Validate + store a cover image straight away (same as Kanvas); the course create call references the name."""
    try:
        stored_name = course_covers.save_cover(upload.file, upload.filename or "")
    except course_covers.CoverImageError as exc:
        raise HTTPException(422, str(exc))
    return {"cover_image": stored_name}


def upload_media(upload: UploadFile, kind: str) -> dict:
    """Validate + store a module's image/video/document attachment straight away (same as Kanvas); the module
    create call references the returned name. `kind` is the module type: image, video, document or hybrid."""
    try:
        stored_name = module_media.save_media(upload.file, upload.filename or "", kind)
    except module_media.ModuleMediaError as exc:
        raise HTTPException(422, str(exc))
    return {"media": stored_name}


def upload_scorm(ctx: AuthContext, request: Request, upload: UploadFile) -> dict:
    """Validate + extract a SCORM ZIP and read its manifest straight away (same as Kanvas). The package stays
    unattached until a `scorm` module references it; Kanvas' maintenance purges unattached ones after 24 hours."""
    try:
        parsed = scorm_service.process_upload(upload.file, upload.filename or "")
    except scorm_service.ScormError as exc:
        raise HTTPException(422, str(exc))
    try:
        scorm_service.save_package(ctx.db, parsed)
        audit.record(
            ctx.db, request, action="scorm_uploaded", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
            actor_role=ctx.role_code, entity_type="scorm_package", entity_id=parsed.package_id,
            details={"title": parsed.title, "file": upload.filename},
        )
        ctx.db.commit()
    except Exception:
        scorm_service.delete_package_files(parsed.package_id)  # nothing may stay on disk without its row
        raise
    return {
        "package_id": parsed.package_id, "title": parsed.title, "version": parsed.version,
        "launch_file": parsed.modules[0]["href"], "modules": parsed.modules,
        "size_bytes": parsed.size_bytes, "file_count": parsed.file_count,
    }


# Kanvas' CourseIn fields a tenant cannot choose: the server sets them (see create_course).
_SERVER_OWNED_COURSE_FIELDS = {  # code and the (checked) certificate template are passed separately
    "price", "type", "status", "lms_course_id", "scorm_package", "code", "certificate_id",
}


def _require_free_name(ctx: AuthContext, name: str, exclude_course_id: int | None = None) -> None:
    """Duplicates are looked for among this tenant's own courses only, never in Kanvas's or another tenant's."""
    if repo.name_taken(ctx.db, ctx.tenant_id, (name or "").strip(), exclude_course_id):
        raise HTTPException(409, f"A course named '{name.strip()}' already exists")


def create_course(ctx: AuthContext, request: Request, body: CourseIn) -> Course:
    """kan.courses + kan.tenant_courses in one transaction. No approval flow: the course is approved and Active at once.
    The body is Kanvas' own CourseIn; the fields in _SERVER_OWNED_COURSE_FIELDS are ignored and set here instead
    (`code` is the exception: like Kanvas, the body's code is used, and a blank one is generated)."""
    if body.cover_image and course_covers.cover_path(body.cover_image) is None:
        raise HTTPException(422, "Unknown cover image - upload it first")
    db = ctx.db
    manual_code = (body.code or "").strip().upper()  # CourseIn already validated its format; blank = auto
    repo.lock_course_authoring(db, ctx.tenant_id)
    _require_free_name(ctx, body.name)
    if manual_code and repo.code_taken(db, ctx.tenant_id, manual_code):
        raise HTTPException(409, f"Course code '{manual_code}' is already in use")
    course = Course(
        **body.model_dump(exclude=_SERVER_OWNED_COURSE_FIELDS),
        # code (when not given) and lms_course_id are globally unique: placeholders first, real values once the id is known.
        code=manual_code or f"pending-{uuid.uuid4().hex[:8]}",
        lms_course_id=f"pending-{uuid.uuid4().hex[:8]}",
        price=0,
        type="Free",
        status="Active",
        certificate_id=(
            _certificate_template(ctx, body.certificate_id)
            or certificate_template_ref.default_certificate_id(db)
        ),
        approval_status="approved",
        published_at=utcnow(),  # Active at once, so published now
        created_by=None,  # FK to platform_users; an LMS user cannot be stored here
        is_tenant_creation=True,
        tenant_creator_id=ctx.tenant_id,  # always the caller's tenant, never read from the request
    )
    try:
        repo.add_course(db, course)
        db.flush()
    except IntegrityError:
        db.rollback()
        if not manual_code:
            raise  # a generated placeholder cannot collide, so this is some other failure
        raise HTTPException(409, f"Course code '{manual_code}' is already in use")
    if not manual_code:
        course.code = f"C{course.id:03d}"
    course.lms_course_id = f"LMS-CRS-{1000 + course.id}"
    repo.link_course_to_tenant(db, ctx.tenant_id, course.id, "assigned")  # "who owns it" is course.is_tenant_creation
    audit.record(
        db, request, action="course_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="course", entity_id=course.id, details={"code": course.code, "name": course.name},
    )
    db.commit()
    return course


def _owned_course(ctx: AuthContext, course_id: int) -> Course:
    """The course must have been created by the caller's tenant; anything else (platform or another tenant's) is a 404."""
    course = repo.get_owned_course(ctx.db, ctx.tenant_id, course_id)
    if course is None:
        raise HTTPException(404, "Course not found")
    return course


def _module_dict(module: CourseModule) -> dict:
    return {
        "id": module.id, "course_id": module.course_id, "order": module.order, "title": module.title, "type": module.type,
        "duration": module.duration, "status": module.status, "content": module.content, "media": module.media,
        "scorm_package": module.scorm_package_id,
        "launch_file": module.scorm.launch_file if module.scorm else None,
        "scorm_title": module.scorm.title if module.scorm else None,
        "scorm_version": module.scorm.version if module.scorm else None,
    }


def _question_dict(question: QuizQuestion, course: Course, module: CourseModule | None) -> dict:
    return {
        "id": question.id, "course_id": course.id, "course": course.name, "module_id": question.module_id,
        "module": module.title if module else None, "type": question.type, "category": question.category,
        "text": question.text, "options": question.options, "correct_index": question.correct_index,
        "correct_indices": question.correct_indices or [question.correct_index], "marks": question.marks,
        "explanation": question.explanation,
    }


def _attach_scorm(db, module: CourseModule, package_id: str) -> str | None:
    """Point the module at an uploaded package (same checks as Kanvas). Returns the id of the package it replaced,
    which the caller deletes once the transaction has committed."""
    pkg = repo.get_scorm_package(db, package_id)
    if pkg is None:
        raise HTTPException(400, "Unknown SCORM package - upload the ZIP again")
    used_by = repo.scorm_package_in_use(db, pkg.id, exclude_module_id=module.id)  # module.id is None for a new module
    if used_by is not None:
        raise HTTPException(409, f"That SCORM package is already attached to {'another module' if used_by == 'module' else 'a course'}")
    replaced = module.scorm_package_id if module.scorm_package_id != pkg.id else None
    module.scorm_package_id = pkg.id
    module.scorm = pkg
    return replaced


def _module_of(ctx: AuthContext, course: Course, module_id: int) -> CourseModule:
    module = repo.get_module(ctx.db, module_id)
    if module is None or module.course_id != course.id:
        raise HTTPException(404, "Module not found")
    return module


def create_module(
    ctx: AuthContext, request: Request, course_id: int, body: TenantModuleIn, background: BackgroundTasks | None = None
) -> dict:
    """Same as Kanvas' module create: media / SCORM are referenced by the name or id the upload calls returned."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    if body.media and module_media.media_path(body.media) is None:
        raise HTTPException(422, "Unknown media file - upload it first")
    module = CourseModule(course_id=course.id, status="Active", **body.model_dump(exclude={"scorm_package"}))
    if body.scorm_package:
        _attach_scorm(db, module, body.scorm_package)
    repo.add_module(db, module)
    db.flush()
    audit.record(
        db, request, action="module_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="module", entity_id=module.id, details={"courseId": course.id, "title": module.title, "type": module.type},
    )
    notification_events.course_updated(
        db, background, tenant_id=ctx.tenant_id, course=course, summary=f"new module added: {module.title}", actor_id=ctx.user_id
    )
    db.commit()
    return _module_dict(module)


def create_quiz_question(ctx: AuthContext, request: Request, course_id: int, body: TenantQuizQuestionIn) -> dict:
    """Same rules as Kanvas: the course needs a module first; a module-scoped question must belong to this course."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    module = None
    if body.module_id is not None:
        module = repo.get_module(db, body.module_id)
        if module is None or module.course_id != course.id:
            raise HTTPException(400, "That module does not belong to this course")
    if repo.module_count(db, course.id) == 0:
        raise HTTPException(409, "Add at least one module to this course before creating quiz questions")
    question = repo.add_question(db, QuizQuestion(course_id=course.id, **body.model_dump(exclude={"course_id"})))
    db.flush()
    audit.record(
        db, request, action="quiz_question_created", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="quiz_question", entity_id=question.id,
        details={"courseId": course.id, "moduleId": question.module_id, "type": question.type},
    )
    db.commit()
    return _question_dict(question, course, module)


# ------------------------------------------------------------------------------------------------------- edit
# Edits are partial: only the fields present in the body change (a field sent as null is left as it is, except where
# noted). Only courses this tenant created can be edited; anything else is a 404.
_COURSE_UPDATE_IGNORED = {"price", "type", "lms_course_id", "scorm_package", "remove_scorm", "reason"}
# null clears these (no duration / never expires / no level, instructor, delivery mode or language)
_COURSE_CLEARABLE = {"duration_hours", "cert_valid_months", "level", "instructor_name", "delivery_mode", "language"}
_MODULE_NOT_NULL = {"order", "title", "type", "content", "status"}  # null cannot clear these
_QUESTION_NOT_NULL = {"type", "category", "text", "options", "correct_index", "marks", "explanation"}
# what learners see of a course: changing one of these sends them a Course Update notification
_COURSE_NEWS = {
    "name", "description", "level", "cover_image", "pass_score", "duration_hours", "quiz_question_count", "learning_outcomes",
}


def update_course(
    ctx: AuthContext, request: Request, course_id: int, body: CourseUpdate, background: BackgroundTasks | None = None
) -> Course:
    """Edit a course the tenant created. `status` ("Active"/"Inactive") is the deactivate / reactivate switch: like
    Kanvas, deactivating needs a reason (3+ characters, kept in the audit log). The code cannot be changed."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    deactivating = body.status == "Inactive" and course.status == "Active"
    reactivating = body.status == "Active" and course.status == "Inactive"
    reason = (body.reason or "").strip()
    if deactivating and len(reason) < 3:
        raise HTTPException(422, "Please give a reason for deactivating this course")
    data = {
        k: v
        for k, v in body.model_dump(exclude_unset=True, exclude=_COURSE_UPDATE_IGNORED).items()
        if v is not None or k in _COURSE_CLEARABLE
    }
    certificate_id = data.pop("certificate_id", None)
    if certificate_id is not None:
        data["certificate_id"] = _certificate_template(ctx, certificate_id, course.certificate_id)
    if "name" in data and data["name"].strip().lower() != course.name.strip().lower():
        repo.lock_course_authoring(db, ctx.tenant_id)
        _require_free_name(ctx, data["name"], exclude_course_id=course.id)
    if data.get("cover_image") and course_covers.cover_path(data["cover_image"]) is None:
        raise HTTPException(422, "Unknown cover image - upload it first")
    for field, value in data.items():
        setattr(course, field, value)
    if reactivating and course.published_at is None:
        course.published_at = utcnow()  # the publication date is the first one: a later reactivation keeps it
    action = "course_deactivated" if deactivating else "course_activated" if reactivating else "course_updated"
    audit.record(
        db, request, action=action, tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="course", entity_id=course.id,
        details={"code": course.code, "fields": sorted(data), **({"reason": reason} if deactivating else {})},
    )
    if data.keys() & _COURSE_NEWS and not deactivating:
        notification_events.course_updated(
            db, background, tenant_id=ctx.tenant_id, course=course, summary="the course details were updated",
            actor_id=ctx.user_id,
        )
    db.commit()
    return course


def update_module(
    ctx: AuthContext, request: Request, course_id: int, module_id: int, body: CourseModuleUpdate,
    background: BackgroundTasks | None = None,
) -> dict:
    """Edit a module of a tenant course. It cannot be moved to another course. `status` ("Active"/"Inactive") hides or
    shows the module for learners; a changed media file / SCORM package removes the replaced one after the commit."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    module = _module_of(ctx, course, module_id)
    data = body.model_dump(exclude_unset=True, exclude={"scorm_package", "remove_scorm", "course_id"})
    data = {k: v for k, v in data.items() if v is not None or k not in _MODULE_NOT_NULL}
    if "media" in data:
        data["media"] = data["media"] or None
        if data["media"] and module_media.media_path(data["media"]) is None:
            raise HTTPException(422, "Unknown media file - upload it first")
    old_media = module.media
    for field, value in data.items():
        setattr(module, field, value)
    stale_package: str | None = None
    if body.scorm_package:
        stale_package = _attach_scorm(db, module, body.scorm_package)
    elif body.remove_scorm and module.scorm_package_id:
        stale_package = module.scorm_package_id
        module.scorm_package_id = None
        module.scorm = None
    if stale_package:
        db.flush()  # detach the module before the package row is deleted
        repo.delete_scorm_package(db, stale_package)
    audit.record(
        db, request, action="module_updated", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="module", entity_id=module.id, details={"courseId": course.id, "fields": sorted(data)},
    )
    if (data or stale_package) and module.status == "Active":  # a hidden module is no news to learners
        notification_events.course_updated(
            db, background, tenant_id=ctx.tenant_id, course=course, summary=f"module updated: {module.title}",
            actor_id=ctx.user_id,
        )
    db.commit()
    if "media" in data and old_media and old_media != module.media:
        module_media.delete_media(old_media)  # replaced or cleared: the old file is now unreferenced
    if stale_package:
        scorm_service.delete_package_files(stale_package)
    return _module_dict(module)


def update_quiz_question(ctx: AuthContext, request: Request, course_id: int, question_id: int, body: QuizQuestionUpdate) -> dict:
    """Edit a question of a tenant course (same rules as Kanvas). It stays in its course; `moduleId` may move it to
    another module of the course, or to the final assessment with null."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    question = repo.get_question(db, question_id)
    if question is None or question.course_id != course.id:
        raise HTTPException(404, "Question not found")
    data = body.model_dump(exclude_unset=True, exclude={"course_id"})
    data = {k: v for k, v in data.items() if v is not None or k not in _QUESTION_NOT_NULL}
    module = question.module
    if "module_id" in data:
        module = None
        if data["module_id"] is not None:
            module = repo.get_module(db, data["module_id"])
            if module is None or module.course_id != course.id:
                raise HTTPException(400, "That module does not belong to this course")
    # A true/false question always has exactly these two options; a multi choice one needs 2+ correct answers.
    qtype = data.get("type", question.type)
    if qtype == "true false":
        data["options"] = ["True", "False"]
    options = data.get("options", question.options)
    if qtype == "multi choice":
        picked = sorted(set(data.get("correct_indices", question.correct_indices) or []))
        if len(picked) < 2 or picked[-1] >= len(options):
            raise HTTPException(422, "a multi choice question needs at least two correct answers within the options")
        data["correct_indices"] = picked
        data["correct_index"] = picked[0]
    elif "type" in data or "correct_indices" in data:
        data["correct_indices"] = None
    if data.get("correct_index", question.correct_index) >= len(options):
        raise HTTPException(422, f"correctIndex must be within options (0-{len(options) - 1})")
    for field, value in data.items():
        setattr(question, field, value)
    audit.record(
        db, request, action="quiz_question_updated", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="quiz_question", entity_id=question.id,
        details={"courseId": course.id, "fields": sorted(data)},
    )
    db.commit()
    return _question_dict(question, course, module)


def delete_quiz_question(ctx: AuthContext, request: Request, course_id: int, question_id: int) -> None:
    """Delete a question of a tenant course (the platform's question delete). Attempts keep the question ids they were
    given as plain JSON, so nothing else in the database points at it."""
    db = ctx.db
    course = _owned_course(ctx, course_id)
    question = repo.get_question(db, question_id)
    if question is None or question.course_id != course.id:
        raise HTTPException(404, "Question not found")
    audit.record(
        db, request, action="quiz_question_deleted", tenant_id=ctx.tenant_id, actor_user_id=ctx.user_id,
        actor_role=ctx.role_code, entity_type="quiz_question", entity_id=question.id,
        details={"courseId": course.id, "text": question.text[:120]},
    )
    repo.delete_question(db, question)
    db.commit()


def course_out(ctx: AuthContext, course: Course) -> TenantCourseOut:
    """The saved course with both of its certificates: its own, and the tenant's (see TenantCourseOut)."""
    out = TenantCourseOut.model_validate(course)
    out.course_certificate_id = course.certificate_id
    out.tenant_certificate_id = certificate_template_ref.tenant_certificate_id(ctx.db, ctx.tenant_id)
    out.tenant_certificate_name = certificate_template_ref.display_name(ctx.db, out.tenant_certificate_id)
    return out
