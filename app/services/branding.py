"""The application's one login brand: what the sign-in page shows, the Admin Panel > Branding form, and the logo on a
DEFAULT certificate.

The brand is made on the first save and linked to the tenant (tenants.brand_id). Its images live in its own folder
(services/brand_images.py); an uploaded one it no longer points at is deleted after the commit."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException, Request, UploadFile, status
from pydantic import ValidationError
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.security import AuthContext
from ..models import Brand
from ..repositories import branding as repo
from ..schemas.branding import BrandAdminOut, BrandFeaturePoint, BrandImageOut, BrandIn, BrandLoginPage, BrandOut
from . import audit, brand_images

# ---- sign-in page (public) -------------------------------------------------------------------------------------------


def image_file(db: Session, brand_id: int, name: str) -> Path | None:
    """The file `<branding_dir>/<brand_id>/<name>` of an active brand, or None. `name` must be a plain image file name,
    so it cannot point outside the brand's folder."""
    if not brand_images.BRAND_IMAGE_NAME_RE.match(name) or repo.get_active(db, brand_id) is None:
        return None
    path = Path(get_settings().branding_dir).resolve() / str(brand_id) / name
    return path if path.is_file() else None


def normalize(host: str) -> str:
    """Domains are stored lowercase, so compare lowercase."""
    return host.strip().lower()


def is_active_host(db: Session, host: str) -> bool:
    """Used by CORS: is this the tenant's own domain?"""
    return repo.is_tenant_host(db, normalize(host))


def get_for_host(db: Session, host: str) -> BrandOut:
    """What the login page needs. The application has one tenant, so every host it is opened on shows that tenant's brand;
    with no brand saved it gets no colours and the frontend keeps its default look. `is_user_domain_active` is False only
    before the application is set up."""
    found = repo.current(db)
    if found is None:
        return BrandOut(is_user_domain_active=False)
    tenant, brand = found
    return brand_out(normalize(host), tenant.name, brand, tenant_name=tenant.name)


# ---- Admin Panel > Branding ------------------------------------------------------------------------------------------
DEFAULT_SECONDARY = "#ffffff"  # brands.secondary_color is NOT NULL: a new brand saved without one gets white
IMAGE_FIELDS = ("logo_url", "favicon_url", "login_hero_image_url")
# What the audit entry calls each field that changed.
LABELS = {
    "display_name": "name", "short_name": "short name", "logo_url": "logo", "favicon_url": "tab icon",
    "primary_color": "primary colour", "secondary_color": "secondary colour", "accent_color": "accent colour",
    "login_hero_image_url": "sign-in picture", "login_headline": "headline", "login_tagline": "paragraph",
    "login_feature_points": "feature points", "login_page": "sign-in layout", "support_email": "support email",
}


def get(ctx: AuthContext) -> BrandAdminOut | None:
    """The saved brand; None until one is saved (the app then shows its default look)."""
    brand = repo.tenant_brand(ctx.db, ctx.tenant_id)
    return brand_admin_out(brand) if brand is not None else None


def _images(brand: Brand) -> set[str]:
    return {v for v in (getattr(brand, f) for f in IMAGE_FIELDS) if v}


def save(ctx: AuthContext, request: Request | None, body: BrandIn) -> BrandAdminOut:
    db = ctx.db
    brand = repo.tenant_brand(db, ctx.tenant_id)
    created = brand is None
    values = body.model_dump(exclude={"is_active"})
    if values["secondary_color"] is None:  # not sent: keep the stored one
        values["secondary_color"] = DEFAULT_SECONDARY if created else brand.secondary_color
    if created:
        brand = Brand(is_active=True, **{f: v for f, v in values.items() if f not in IMAGE_FIELDS})
        repo.add(db, brand)
        db.flush()  # the id names the folder its images go into
        repo.link_to_tenant(db, ctx.tenant_id, brand.id)
    before_images = _images(brand)
    try:
        values |= {f: brand_images.stored_value(brand.id, getattr(body, f)) for f in IMAGE_FIELDS}
    except brand_images.BrandImageError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))
    changed = [LABELS[f] for f, v in values.items() if getattr(brand, f) != v]
    for field, value in values.items():
        setattr(brand, field, value)
    brand.is_active = True
    if created or changed:
        brand.updated_at = datetime.now(timezone.utc)
        audit.record(
            db, request, action="brand_created" if created else "brand_updated", tenant_id=ctx.tenant_id,
            actor_user_id=ctx.user_id, actor_role=ctx.role_code, entity_type="branding", entity_id=brand.id,
            details={"name": brand.display_name, **({} if created else {"changed": changed})},
        )
        db.commit()
        for name in before_images - _images(brand):
            brand_images.delete(brand.id, name)
    return brand_admin_out(brand)


def upload_image(kind: str, upload: UploadFile) -> BrandImageOut:
    """Validate + store the image now; the returned URL is sent back as that field when the brand is saved."""
    try:
        return BrandImageOut(url=brand_images.save(upload.file, upload.filename or "", kind))
    except brand_images.BrandImageError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc))


# ---- logo on a default certificate -----------------------------------------------------------------------------------
def _brand_logo_exists(brand_id: int, name: str) -> bool:
    return (Path(get_settings().branding_dir).resolve() / str(brand_id) / name).is_file()


def _brand_logo_url(brand_id: int, stored: str | None) -> str | None:
    """A brand's logo as a public URL: an address as stored, a file name as its image route (GET /api/brands/{id}?image=).
    None when it has no logo, or its file is gone."""
    if not stored:
        return None
    if stored.startswith(("http://", "https://")):
        return stored
    return f"/api/brands/{brand_id}?image={quote(stored)}" if _brand_logo_exists(brand_id, stored) else None


def default_certificate_logo_url(db: Session, tenant_id: int) -> str | None:
    """The top-right logo of a DEFAULT certificate: the logo of the tenant's brand (brands.logo_url via tenants.brand_id,
    set in Admin Panel > Branding), and nothing when it has none (or no active brand). Every other certificate draws its
    template's own tenant_logo instead (certificate_templates)."""
    row = repo.active_brand_logo(db, tenant_id)
    return _brand_logo_url(*row) if row else None


# ---- brand rows as API answers ---------------------------------------------------------------------------------------
def _login_page(raw) -> BrandLoginPage | None:
    """The stored sign-in layout; None (the tenant app's default) when never saved or not readable (a hand-edited row)."""
    if not raw:
        return None
    try:
        return BrandLoginPage.model_validate(raw)
    except ValidationError:
        return None


def brand_out(host: str, name: str, b: Brand | None, tenant_name: str | None = None) -> BrandOut:
    """The answer for an active domain. `name` stands in when there is no brand row: no colours then, so the frontend
    keeps its default look. `tenant_name` is the owning tenant's name, sent as is."""
    if b is None:
        return BrandOut(is_user_domain_active=True, host=host, tenant_name=tenant_name, display_name=name, short_name=name)
    return BrandOut(
        is_user_domain_active=True,
        brand_id=b.id,
        host=host,
        tenant_name=tenant_name,
        display_name=b.display_name,
        short_name=b.short_name,
        logo_url=b.logo_url,  # the image file names, as stored: the client fetches GET /api/brands/{brandId}?image=<name>
        favicon_url=b.favicon_url,
        primary_color=b.primary_color,
        secondary_color=b.secondary_color,
        accent_color=b.accent_color,
        login_hero_image_url=b.login_hero_image_url,
        login_headline=b.login_headline,
        login_tagline=b.login_tagline,
        login_feature_points=b.login_feature_points,
        login_page=_login_page(b.login_page),
        support_email=b.support_email,
    )


def _feature_point(raw) -> BrandFeaturePoint | None:
    """A stored point: a plain string (rows typed in by hand) or a {title, text} object, read the way the tenant app does."""
    if isinstance(raw, str):
        return BrandFeaturePoint(text=raw[:160]) if raw.strip() else None
    if not isinstance(raw, dict):
        return None
    title = str(raw.get("title") or raw.get("heading") or "")[:60]
    text = str(raw.get("text") or raw.get("description") or raw.get("body") or "")[:160]
    return BrandFeaturePoint(title=title, text=text) if title.strip() or text.strip() else None


def _stored_points(raw) -> list:
    """Stored points are a JSON array, or an object keyed "1", "2", ... (rows typed in by hand), read in key order."""
    if isinstance(raw, dict):
        return [raw[k] for k in sorted(raw, key=lambda k: int(k) if str(k).isdigit() else float("inf"))]
    return raw if isinstance(raw, list) else []


def _brand_image_url(brand_id: int, stored: str | None) -> str | None:
    """A stored file name as its image route (services/brand_images.py reads it back on a save); an address as is."""
    if not stored or stored.startswith(("http://", "https://", "/")):
        return stored
    return f"/api/brands/{brand_id}?image={stored}"


def brand_admin_out(b: Brand) -> BrandAdminOut:
    points = [p for p in map(_feature_point, _stored_points(b.login_feature_points)) if p is not None]
    return BrandAdminOut(
        id=b.id,
        display_name=b.display_name,
        short_name=b.short_name,
        logo_url=_brand_image_url(b.id, b.logo_url),
        favicon_url=_brand_image_url(b.id, b.favicon_url),
        primary_color=b.primary_color,
        secondary_color=b.secondary_color,
        accent_color=b.accent_color,
        login_hero_image_url=_brand_image_url(b.id, b.login_hero_image_url),
        login_headline=b.login_headline,
        login_tagline=b.login_tagline,
        login_feature_points=points,
        login_page=_login_page(b.login_page),
        support_email=b.support_email,
        is_active=b.is_active,
    )
