"""Course catalog: search the published courses of the caller's organisation (Self-Service > Course Catalog)."""
from __future__ import annotations

import re

from fastapi import HTTPException

from ..core.constants import CATEGORY_TYPES, COURSE_LEVELS, DELIVERY_MODES
from ..repositories import course_search as repo
from ..schemas.common import PageParams, paged
from ..core.security import AuthContext
from .courses import catalog_fields, cover_url

MAX_TERMS = 10  # words of the search text that are used; the rest are ignored
MAX_FILTER_VALUES = 30  # values of one filter


def split_values(raw: str | None) -> list[str]:
    """A comma-separated filter value: blanks and repeats dropped, at most MAX_FILTER_VALUES values."""
    if not raw:
        return []
    out: list[str] = []
    for part in raw.split(","):
        value = re.sub(r"\s+", " ", part.strip())
        if value and value not in out:
            out.append(value)
    if len(out) > MAX_FILTER_VALUES:
        raise HTTPException(422, f"At most {MAX_FILTER_VALUES} values per filter")
    return out


def search_terms(text: str | None) -> list[str]:
    """The words of the search text. A word with no letter or digit (a lone "-" or ",") would match almost anything, so
    it is left out; so are repeats."""
    terms: list[str] = []
    for word in (text or "").split():
        if re.search(r"[^\W_]", word) and word.lower() not in (t.lower() for t in terms):
            terms.append(word)
    return terms[:MAX_TERMS]


def build_search(
    *, q: str | None, category: str | None, level: str | None, delivery_mode: str | None, language: str | None,
    band: str | None, grade: str | None, min_hours: float | None, max_hours: float | None, availability: str | None,
    sort: str, order: str | None,
) -> repo.CourseSearch:
    if min_hours is not None and max_hours is not None and min_hours > max_hours:
        raise HTTPException(422, "minHours cannot be more than maxHours")
    # title sorts A-Z by default; the others put the newest, best rated and most popular first
    descending = (order or ("asc" if sort == "title" else "desc")) == "desc"
    return repo.CourseSearch(
        terms=search_terms(q), categories=split_values(category), levels=split_values(level),
        delivery_modes=split_values(delivery_mode), languages=split_values(language), bands=split_values(band),
        grades=split_values(grade), min_hours=min_hours, max_hours=max_hours,
        enrollment_open=None if availability is None else availability == "open", sort=sort, descending=descending,
    )


def _hit_dict(hit: repo.CourseHit) -> dict:
    c = hit.course
    return {
        "id": c.id, "code": c.code, "name": c.name, "category": c.category, "level": c.level,
        "description": c.description or "", "duration_hours": c.duration_hours, "cover_image_url": cover_url(c.cover_image),
        "module_count": hit.module_count, "is_tenant_creation": bool(c.is_tenant_creation), **catalog_fields(c),
        "rating": round(hit.rating, 1) if hit.rating is not None else None, "rating_count": hit.rating_count,
        "learner_count": hit.learner_count, "my_enrollment_id": hit.my_enrollment_id,
    }


def search_courses(ctx: AuthContext, search: repo.CourseSearch, p: PageParams) -> dict:
    hits, total = repo.search(ctx.db, ctx.tenant_id, ctx.user_id, search, limit=p.page_size, offset=p.offset)
    return paged([_hit_dict(h) for h in hits], total, p)


def _natural_key(value: str):
    """"B2" before "B10": digits compare as numbers."""
    return [(0, int(part), "") if part.isdigit() else (1, 0, part.lower()) for part in re.split(r"(\d+)", value) if part]


def distinct_values(values) -> list[str]:
    """Each value once (ignoring case, the first spelling kept), in natural order."""
    seen: dict[str, str] = {}
    for v in values:
        if v and str(v).strip():
            seen.setdefault(str(v).strip().lower(), str(v).strip())
    return sorted(seen.values(), key=_natural_key)


def _fixed_then_others(fixed: list[str], present) -> list[str]:
    extra = sorted({v for v in present if v and v not in fixed}, key=str.lower)
    return [*fixed, *extra]


def search_options(ctx: AuthContext) -> dict:
    rows = repo.facet_rows(ctx.db, ctx.tenant_id)
    durations = [float(r[7]) for r in rows if r[7] is not None]
    return {
        "categories": _fixed_then_others(list(CATEGORY_TYPES), (r[0] for r in rows)),
        "levels": _fixed_then_others(list(COURSE_LEVELS), (r[1] for r in rows)),
        "delivery_modes": _fixed_then_others(list(DELIVERY_MODES), (r[2] for r in rows)),
        "languages": distinct_values(r[3] for r in rows),
        "bands": distinct_values(v for r in rows for v in (r[4] or [])),
        "grades": distinct_values(v for r in rows for v in (r[5] or [])),
        "max_duration_hours": max(durations) if durations else None,
    }


def tag_suggestions(ctx: AuthContext) -> dict:
    """The languages, bands, grades and keywords the tenant's courses already use: the course form offers them."""
    rows = repo.tenant_course_tags(ctx.db, ctx.tenant_id)
    return {
        "language_options": distinct_values(r[0] for r in rows),
        "band_options": distinct_values(v for r in rows for v in (r[1] or [])),
        "grade_options": distinct_values(v for r in rows for v in (r[2] or [])),
        "keyword_options": distinct_values(v for r in rows for v in (r[3] or [])),
    }
