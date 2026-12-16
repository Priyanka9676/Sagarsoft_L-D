"""The course catalogue and the LMS Content page."""
from __future__ import annotations

from decimal import Decimal

from fastapi import HTTPException, status

from ..models import Course, LmsCertificate
from . import audience, certificate_template_ref, quiz as quiz_service
from ..core.utils import utcnow
from ..repositories import courses as repo
from ..schemas.learning import ContentModuleOut, ContentQuizQuestionOut, ContentScormOut, ModuleOut
from ..core.security import AuthContext
from .certificates import certificate_valid_until, detail_out, number_prefix
from .learning_progress import final_question_count


def cover_url(cover_image: str | None) -> str | None:
    # Cover images are non-sensitive marketing images served by Kanvas' plain-<img> route.
    return f"/courses/covers/{cover_image}" if cover_image else None


def _course_dict(c: Course, module_count: int, has_scorm: bool) -> dict:
    return {
        "id": c.id, "code": c.code, "name": c.name, "category": c.category, "level": c.level,
        "description": c.description or "", "duration_hours": c.duration_hours, "pass_score": c.pass_score,
        "has_scorm": bool(has_scorm), "module_count": module_count or 0, "cover_image_url": cover_url(c.cover_image),
        # every course is the organisation's own; the flag is kept for the web app (see CourseOut)
        "is_tenant_creation": True, "course_certificate_id": c.certificate_id,
        **catalog_fields(c),
    }


def catalog_fields(c: Course) -> dict:
    """The course's catalog details (instructor, tags, delivery, language, enrolment, publication date)."""
    return {
        "audience_org": c.audience_org, "audience_cells": list(c.audience_cells or []),
        "instructor_name": c.instructor_name, "keywords": list(c.keywords or []), "bands": list(c.bands or []),
        "grades": list(c.grades or []), "delivery_mode": c.delivery_mode, "language": c.language,
        "enrollment_open": c.enrollment_open is not False, "published_at": c.published_at,
    }


def list_courses(ctx: AuthContext) -> list[dict]:
    return [_course_dict(c, mc, hs) for c, mc, hs in repo.list_courses(ctx.db)]


def get_course(ctx: AuthContext, course_id: int) -> dict:
    row = repo.get_course(ctx.db, course_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    c, mc, hs = row
    mods = repo.active_modules(ctx.db, [c.id])[c.id]
    return {
        **_course_dict(c, mc, hs),
        "has_final_assessment": final_question_count(ctx.db, c.id) > 0,  # no questions -> no final assessment to show
        "modules": [ModuleOut(id=m.id, order=m.order, title=m.title, type=m.type, duration=m.duration) for m in mods],
    }


_STATUS_FILTERS = {"all": None, "active": "Active", "inactive": "Inactive"}


def content_courses(ctx: AuthContext, created_only: bool = False, status_filter: str | None = None) -> list[dict]:
    """The courses for the LMS Content page. `status_filter` Active / Inactive (any case) narrows by course
    status; All or None means both (the page's Active / Inactive / All tabs)."""
    wanted = (status_filter or "all").strip().lower()
    if wanted not in _STATUS_FILTERS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "status must be Active, Inactive or All")
    status_value = _STATUS_FILTERS[wanted]
    db = ctx.db
    rows = repo.list_courses(db, status_value)
    # the page also shows the deactivated modules (so they can be reactivated)
    mods = repo.modules_of(db, [c.id for c, _, _ in rows], active_only=False)
    pkg_ids = {c.scorm_package_id for c, _, _ in rows if c.scorm_package_id} | {
        m.scorm_package_id for ms in mods.values() for m in ms if m.scorm_package_id
    }
    pkgs = repo.scorm_packages(db, pkg_ids)
    question_counts = repo.quiz_question_counts(db, [c.id for c, _, _ in rows])
    out = []
    for c, mc, hs in rows:
        pkg = pkgs.get(c.scorm_package_id) if c.scorm_package_id else None
        out.append(
            {
                **_course_dict(c, mc, hs),
                "quiz_question_count": question_counts.get(c.id, 0),
                "modules": [
                    ContentModuleOut(
                        id=m.id, order=m.order, title=m.title, type=m.type, duration=m.duration,
                        has_scorm=m.scorm_package_id is not None, scorm_package_id=m.scorm_package_id,
                        content=m.content or "", media_url=f"/course-modules/media/{m.media}" if m.media else None,
                        status=m.status,
                    )
                    for m in mods[c.id]
                ],
                "scorm": ContentScormOut(
                    package_id=pkg.id, title=pkg.title, version=pkg.version, sco_count=len(pkg.modules or []) or 1
                ) if pkg else None,
                "learning_outcomes": list(c.learning_outcomes or []),
                "status": c.status,
                "approval_status": c.approval_status.value,
                "rejection_reason": c.rejection_reason,
                "quiz_questions_per_attempt": c.quiz_question_count,
                "cert_valid_months": c.cert_valid_months,
                "completion_message": c.completion_message,
            }
        )
    return out


def content_quiz(ctx: AuthContext, course_id: int) -> list[ContentQuizQuestionOut]:
    """Quiz questions with their correct answers for the read-only LMS Content preview."""
    row = repo.get_course(ctx.db, course_id)
    if row is None:
        # a deactivated course is still readable (so it can be reviewed and reactivated)
        row = repo.get_course(ctx.db, course_id, include_inactive=True)
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    return [
        ContentQuizQuestionOut(
            id=q.id, type=q.type, category=q.category, text=q.text, options=list(q.options or []),
            correct_index=q.correct_index, correct_indices=quiz_service.correct_indices(q),
            marks=max(1, q.marks or 1), explanation=q.explanation or "", module_id=q.module_id,
        )
        for q in repo.quiz_questions(ctx.db, course_id)
    ]


def _sample_certificate(ctx: AuthContext, course_id: int) -> LmsCertificate:
    """A certificate of the course for a sample learner, as it would be issued today. Nothing is issued or stored."""
    row = repo.get_course(ctx.db, course_id, include_inactive=True)  # also reviewed before the course is approved
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Course not found")
    course = row[0]
    now = utcnow()
    template_id = certificate_template_ref.current_template_id(ctx.db, course)
    # numbered as a real one would be
    number = f"{number_prefix()}-CERTIFICATE-NUMBER"
    sample = LmsCertificate(  # transient: never added to the session
        enrollment_id=0, user_id=ctx.user_id, course_id=course.id, number=number,
        learner_name="Sample Learner", course_name=course.name, certificate_templates_id=template_id,
        score=Decimal(str(course.pass_score)) if course.pass_score is not None else None,
        valid_until=certificate_valid_until(ctx.db, course, now.date()), is_active=True, issued_at=now,
    )
    return sample


def content_certificate_sample(ctx: AuthContext, course_id: int):
    """The course's sample certificate as details: the LMS draws it (CertificateSheet) and downloads that drawing as the PDF."""
    return detail_out(ctx.db, _sample_certificate(ctx, course_id))

