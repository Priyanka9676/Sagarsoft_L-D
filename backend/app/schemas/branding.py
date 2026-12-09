"""The login brand: what the sign-in page shows (public) and the Admin Panel > Branding form."""
import re
from typing import Annotated, Literal

from pydantic import EmailStr, Field, StringConstraints, field_validator

from .common import HEX_COLOR_RE, CamelModel

Text120 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


# ------------------------------------------------------------------------------------------------------- brands
class BrandFeaturePoint(CamelModel):
    """One point under the sign-in page's paragraph: a bold title and / or a line of text."""

    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] = ""
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] = ""


class BrandLoginPage(CamelModel):
    """The sign-in page's layout and extra wording. Empty strings mean "not shown" (or the tenant app's default)."""

    # bold: big headline on the accent colour, numbered points; centered ("Glass" on the Branding page): the headline and
    # the form on a see-through panel, centred over a full-page background (its card is always in the centre)
    template: Literal["classic", "bold", "centered"] = "bold"
    eyebrow: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""  # small capitals above the headline
    card_title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] = ""
    card_subtitle: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] = ""
    help_text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] = ""  # under the form
    footer_text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=160)] = ""  # bold only
    ruler: bool = False  # bold only: a tape-measure strip along the foot of the brand panel
    picture_fill: Literal["panel", "page"] = "panel"  # the login hero image behind the brand panel, or the whole page
    logo_position: Literal["left", "center", "right"] = "left"  # at the top of the brand panel (of the page when centred)
    # center: the logo and the card on the full background (the headline and paragraph are not shown)
    card_position: Literal["left", "center", "right"] = "right"

    @field_validator("eyebrow", "card_title", "card_subtitle", "help_text", "footer_text", mode="before")
    @classmethod
    def _no_text(cls, value):
        return "" if value is None else value


class BrandOut(CamelModel):
    """What a tenant's login page needs to theme itself. Public (no auth), so only presentation fields and the brand's
    id (which is what the brand image routes take): never the timestamps. `is_user_domain_active` False means the
    domain is unknown or switched off (the page shows "page not found") and every other field is None."""

    is_user_domain_active: bool
    brand_id: int | None = None  # None when the tenant has no brand yet
    host: str | None = None
    tenant_name: str | None = None  # the tenant the domain belongs to; None for a KANVAS_CORS_ORIGINS host with no tenant row
    display_name: str | None = None
    short_name: str | None = None
    logo_url: str | None = None
    favicon_url: str | None = None
    primary_color: str | None = None  # None when there is no brand row: a tenant without one, or a KANVAS_CORS_ORIGINS host
    secondary_color: str | None = None
    accent_color: str | None = None
    login_hero_image_url: str | None = None
    login_headline: str | None = None
    login_tagline: str | None = None
    login_feature_points: list | dict | None = None  # returned exactly as stored (JSON array or {"1": "...", ...})
    login_page: BrandLoginPage | None = None  # the sign-in layout and extra wording; None: the tenant app's default layout
    support_email: str | None = None


# Brand images (services/brand_images.py): a fresh upload, an image already on the brand, or an http(s) address.
# What is stored (a file name or the address) must fit the 80-character brands.logo_url / favicon_url /
# login_hero_image_url columns, so the pasted address and the file name are capped at that length.
BRAND_IMAGE_MAX_LENGTH = 80
BRAND_IMAGE_RE = re.compile(
    r"^(/brands/images/[0-9a-f]{32}\.(png|jpe?g|gif|webp|svg|ico)|/api/brands/[1-9][0-9]*\?image=[A-Za-z0-9._-]{1,80}|https?://[^\s<>\"']{1,73})$"
)


def _blank_to_none(value):
    return None if isinstance(value, str) and not value.strip() else value


class BrandIn(CamelModel):
    """A brand's Save on the Branding page: everything a tenant's sign-in page and workspace take their look from. The
    domain is not part of it (it is the tenant's). Empty strings mean "not set" (the tenant app then shows the KANVAS
    default for that part)."""

    display_name: Text120
    short_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    logo_url: str | None = None
    favicon_url: str | None = None
    primary_color: str
    secondary_color: str | None = None  # None keeps the stored one (#ffffff on a new brand)
    accent_color: str | None = None
    login_hero_image_url: str | None = None
    login_headline: Annotated[str, StringConstraints(strip_whitespace=True, max_length=35)] | None = None  # brands.login_headline
    login_tagline: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    login_feature_points: list[BrandFeaturePoint] = Field(default_factory=list, max_length=4)
    login_page: BrandLoginPage | None = None  # None: the tenant app's default layout
    support_email: EmailStr | None = None
    is_active: bool = True  # an inactive brand can't be picked for a tenant; tenants already on it keep it

    @field_validator("logo_url", "favicon_url", "secondary_color", "accent_color", "login_hero_image_url",
                     "login_headline", "login_tagline", "support_email", mode="before")
    @classmethod
    def _optional(cls, value):
        return _blank_to_none(value)

    @field_validator("primary_color", "secondary_color", "accent_color")
    @classmethod
    def _hex(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not HEX_COLOR_RE.match(value):
            raise ValueError("must be a hex colour such as #5c2d91")
        return value.lower()

    @field_validator("logo_url", "favicon_url", "login_hero_image_url")
    @classmethod
    def _image(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not BRAND_IMAGE_RE.match(value):
            raise ValueError("must be an uploaded image or an http(s) address")
        # An address is stored as it is, so it must fit the column. The other forms store only a file name, which
        # BRAND_IMAGE_RE already caps.
        if value.startswith(("http://", "https://")) and len(value) > BRAND_IMAGE_MAX_LENGTH:
            raise ValueError(f"must be {BRAND_IMAGE_MAX_LENGTH} characters or fewer")
        return value

    @field_validator("login_feature_points", mode="before")
    @classmethod
    def _no_points(cls, value):
        return [] if value is None else value

    @field_validator("login_feature_points")
    @classmethod
    def _points(cls, value: list[BrandFeaturePoint]) -> list[BrandFeaturePoint]:
        return [p for p in value if p.title or p.text]


class BrandTenantOut(CamelModel):
    """A tenant that uses a brand."""

    id: int
    name: str
    domain: str


class BrandAdminOut(CamelModel):
    """A brand on the Branding page, with the tenants that use it (a change to it restyles all of them)."""

    id: int
    display_name: str
    short_name: str
    logo_url: str | None
    favicon_url: str | None
    primary_color: str
    secondary_color: str
    accent_color: str | None
    login_hero_image_url: str | None
    login_headline: str | None
    login_tagline: str | None
    login_feature_points: list[BrandFeaturePoint]
    support_email: str | None
    is_active: bool
    login_page: BrandLoginPage | None = None  # None: never saved (the tenant app's default layout)
    tenants: list[BrandTenantOut] = []


class BrandImageOut(CamelModel):
    url: str
