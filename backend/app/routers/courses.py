"""Courses assigned to the caller's tenant, the course catalog search and the read-only LMS Content page."""
from typing import Literal

from fastapi import APIRouter, Depends, Query

from ..schemas.common import PageParams, Paged
from ..schemas.learning import (
    CertificateDetailOut, ContentCourseOut, ContentQuizQuestionOut, CourseDetailOut, CourseOut, CourseSearchItemOut,
    CourseSearchOptionsOut,
)
from ..core.security import AuthContext, require_privilege, require_any_privilege
from ..services import course_search, courses as service

router = APIRouter(tags=["LMS Courses"])

_CATALOG_READERS = ("content.view", "learning.view")
_SEVERAL = "Several values separated by commas; any of them matches."


@router.get("/courses", response_model=list[CourseOut])
def list_courses(ctx: AuthContext = Depends(require_any_privilege(*_CATALOG_READERS))):
    return service.list_courses(ctx)


# Declared before /courses/{course_id}, which would otherwise take "search" for a course id.
@router.get("/courses/search", response_model=Paged[CourseSearchItemOut])
def search_courses(
    q: str | None = Query(
        None, max_length=200,
        description="Words to find in the title, code, description, instructor name, keywords, bands or grades (all must be found)",
    ),
    category: str | None = Query(None, description=_SEVERAL),
    level: str | None = Query(None, description=f"Difficulty level. {_SEVERAL}"),
    delivery_mode: str | None = Query(None, alias="deliveryMode", description=_SEVERAL),
    language: str | None = Query(None, description=_SEVERAL),
    band: str | None = Query(None, description=_SEVERAL),
    grade: str | None = Query(None, description=_SEVERAL),
    min_hours: float | None = Query(None, alias="minHours", ge=0, le=1000, description="Duration of at least this many hours"),
    max_hours: float | None = Query(None, alias="maxHours", ge=0, le=1000, description="Duration of at most this many hours"),
    availability: Literal["open", "closed"] | None = Query(None, description="Enrollment availability"),
    sort: Literal["title", "published", "rating", "popularity"] = Query("title"),
    order: Literal["asc", "desc"] | None = Query(
        None, description="Default: asc for title, desc (newest, best rated, most popular first) for the others"
    ),
    p: PageParams = Depends(),
    ctx: AuthContext = Depends(require_any_privilege(*_CATALOG_READERS)),
):
    """The published (Active) courses of the caller's organisation that match, a page at a time. A course without a
    duration is left out while a duration filter is set; one without ratings comes last when sorting by rating."""
    search = course_search.build_search(
        q=q, category=category, level=level, delivery_mode=delivery_mode, language=language, band=band, grade=grade,
        min_hours=min_hours, max_hours=max_hours, availability=availability, sort=sort, order=order,
    )
    return course_search.search_courses(ctx, search, p)


@router.get("/courses/search/options", response_model=CourseSearchOptionsOut)
def course_search_options(ctx: AuthContext = Depends(require_any_privilege(*_CATALOG_READERS))):
    """The catalog's filter choices."""
    return course_search.search_options(ctx)


@router.get("/courses/{course_id}", response_model=CourseDetailOut)
def get_course(course_id: int, ctx: AuthContext = Depends(require_any_privilege(*_CATALOG_READERS))):
    return service.get_course(ctx, course_id)


@router.get("/content/courses", response_model=list[ContentCourseOut])
def content_courses(
    status_filter: str | None = Query(None, alias="status", description="Active | Inactive | All (default All)"),
    is_tenant_creation: bool = Query(False, alias="isTenantCreation", description="true = only the courses this tenant created"),
    ctx: AuthContext = Depends(require_privilege("content.view")),
):
    """Every course assigned to or created by the caller's tenant, Active and Inactive. `?status=Active` / `Inactive`
    narrows by course status (`All` or no value = both); `?isTenantCreation=true` narrows to the ones the tenant created
    itself - the ones it can add modules and quiz questions to. Each course carries its `isTenantCreation` flag."""
    return service.content_courses(ctx, created_only=is_tenant_creation, status_filter=status_filter)


@router.get("/content/courses/{course_id}/quiz", response_model=list[ContentQuizQuestionOut])
def content_quiz(course_id: int, ctx: AuthContext = Depends(require_privilege("content.view"))):
    return service.content_quiz(ctx, course_id)


@router.get("/content/courses/{course_id}/certificate/sample", response_model=CertificateDetailOut)
def content_certificate_sample(course_id: int, ctx: AuthContext = Depends(require_privilege("content.view"))):
    """The course's sample certificate as details (a placeholder learner; nothing is issued), for the LMS to draw on screen."""
    return service.content_certificate_sample(ctx, course_id)

