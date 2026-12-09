"""Certificate templates (Content > Certificate Templates) and the built-in certificate design."""
from typing import Literal
from uuid import UUID

from pydantic import Field, field_validator

from .common import HEX_COLOR_RE, ActiveState, CamelModel


# ---------------------------------------------------------- certificate templates
# A certificate's design: both apps draw it (on screen and in the PDF they download) with their CertificateSheet.
CertificateLayout = Literal["classic", "modern", "elegant", "corporate", "minimal", "sidebar"]


class CertificateTemplateOut(CamelModel):
    id: int  # this version's id; a certificate issued under it keeps pointing at it
    certificate_id: UUID  # shared by every version of the template: a course holds it, and an update is addressed by it
    version: int = 1
    name: str
    logo: str
    background_image: str | None = None
    colors: list[str]
    signatures: list[str]
    status: ActiveState
    title_text: str
    intro_text: str
    show_pass_score: bool
    signature_details: list[dict]
    layout: CertificateLayout = "classic"
    tenant_logo: str | None = None  # the top-right logo; None: none is drawn (the default template draws each tenant's brand logo)
    is_default: bool = False  # True: the template the course forms pre-select


# A template's pictures arrive as their URLs (services/certificate_images.py), longer than the file names stored.
CERTIFICATE_IMAGE_MAX = 200


class CertificateTemplateIn(CamelModel):
    name: str = Field(min_length=1, max_length=80)
    logo: str = Field(default="Company Default", max_length=CERTIFICATE_IMAGE_MAX)
    background_image: str | None = Field(default=None, max_length=CERTIFICATE_IMAGE_MAX)
    colors: list[str] = Field(min_length=3, max_length=3)
    signatures: list[str] = Field(default_factory=list)
    status: ActiveState = "Active"
    title_text: str = Field(default="CERTIFICATE OF COMPLETION", max_length=120)
    intro_text: str = Field(default="This is to certify that", max_length=200)
    show_pass_score: bool = True
    signature_details: list[dict] = Field(default_factory=list, max_length=2)
    layout: CertificateLayout = "classic"
    tenant_logo: str | None = Field(default=None, max_length=CERTIFICATE_IMAGE_MAX)

    @field_validator("colors")
    @classmethod
    def _check_colors(cls, colors: list[str]) -> list[str]:
        bad = [c for c in colors if not HEX_COLOR_RE.match(c)]
        if bad:
            raise ValueError(f"Invalid hex color(s): {', '.join(bad)}")
        return colors


class CertificateTemplateUpdate(CamelModel):
    reason: str | None = Field(default=None, max_length=300)
    # A rename is safe: courses and certificates point at a template by id, so only this template's own name changes.
    # Leaving it out (or sending null) keeps the name.
    name: str | None = Field(default=None, min_length=1, max_length=80)
    logo: str | None = Field(default=None, max_length=CERTIFICATE_IMAGE_MAX)
    background_image: str | None = Field(default=None, max_length=CERTIFICATE_IMAGE_MAX)
    colors: list[str] | None = Field(default=None, min_length=3, max_length=3)
    signatures: list[str] | None = None
    status: ActiveState | None = None
    title_text: str | None = Field(default=None, max_length=120)
    intro_text: str | None = Field(default=None, max_length=200)
    show_pass_score: bool | None = None
    signature_details: list[dict] | None = Field(default=None, max_length=2)
    layout: CertificateLayout | None = None
    tenant_logo: str | None = Field(default=None, max_length=CERTIFICATE_IMAGE_MAX)  # sent as null to clear it

    @field_validator("colors")
    @classmethod
    def _check_colors(cls, colors: list[str] | None) -> list[str] | None:
        if colors is None:
            return colors
        bad = [c for c in colors if not HEX_COLOR_RE.match(c)]
        if bad:
            raise ValueError(f"Invalid hex color(s): {', '.join(bad)}")
        return colors




# ---------------------------------------------------------- issued certificates
class CertificateDesignOut(CamelModel):
    logo: str
    background_image: str | None = None
    colors: list[str]
    signatures: list[str]
    signers: list[dict] = Field(default_factory=list)  # the template's enabled slots: {title, name, image}
    layout: CertificateLayout = "classic"
    tenant_logo: str | None = None
