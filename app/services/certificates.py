"""Certificate issuing (idempotent: one per enrolment) and the values a certificate is drawn from.

The backend does not draw certificates. `detail_out` returns an issued (or sample) certificate together with its
Kanvas template's design (kan.certificate_templates): logos, colours, wording, signers and `layout`. Both frontends
draw it with their CertificateSheet component, and the PDF a user downloads is that same drawing, made in the browser.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from ..models import CertificateTemplate, Course, Enrollment, LmsCertificate, LmsUser
from . import certificate_images, certificate_template_ref, course_covers, branding, settings as settings_service
from ..core.utils import add_months, utcnow
from ..repositories import certificates as repo
from ..schemas.certificates import CertificateDesignOut
from ..schemas.learning import CertificateDetailOut, CertificateSignerOut

# The built-in certificate design, drawn when there is no certificate template at all.
DEFAULT_DESIGN = CertificateDesignOut(logo="Company Default", colors=["#5C2D91", "#7B3FA0", "#F5F4F8"], signatures=["Sagarsoft"])
DEFAULT_LOGO = "Company Default"  # a template's `logo` meaning "the company default logo image"
DEFAULT_TITLE = "Certificate of Completion"
DEFAULT_INTRO = "This is to certify that"
LAYOUTS = ("classic", "modern", "elegant", "corporate", "minimal", "sidebar")
_DEFAULT_SIGNER = DEFAULT_DESIGN.signatures[0]


@dataclass(frozen=True)
class CertificateDesign:
    """What a certificate looks like. The defaults are the Kanvas default design."""

    logo: str = DEFAULT_LOGO
    background_image: str | None = None
    colors: tuple[str, ...] = tuple(DEFAULT_DESIGN.colors)  # primary, accent, page background
    title_text: str = DEFAULT_TITLE
    intro_text: str = DEFAULT_INTRO
    show_pass_score: bool = True
    signers: tuple[tuple[str, str, str | None], ...] = ((_DEFAULT_SIGNER, "", None),)  # (title, name, signature image)
    layout: str = "classic"  # classic | modern | elegant (centred) | corporate | minimal | sidebar (left-aligned)
    tenant_logo: str | None = None  # the template's top-right logo (kan.certificate_templates.tenant_logo); None: no logo
    # The default template has no top-right logo of its own: it draws the logo of the tenant's brand (kan.brands.logo_url), and
    # nothing when the brand has none, whatever tenant_logo holds.
    is_default: bool = False
    # The template's certificate_id: its pictures are in that certificate's folder (services/certificate_images.py).
    certificate_id: uuid.UUID | None = None


def _signers(t: CertificateTemplate) -> tuple[tuple[str, str, str | None], ...]:
    """Enabled signature slots (title + name + image); else the plain titles; else the default signer - as the preview does."""
    slots = [
        (str(s.get("title") or "").strip(), str(s.get("name") or "").strip(), s.get("image") or None)
        for s in (t.signature_details or [])
        if isinstance(s, dict) and s.get("enabled") and str(s.get("title") or "").strip()
    ]
    if not slots:
        slots = [(x.strip(), "", None) for x in (t.signatures or []) if isinstance(x, str) and x.strip()]
    return tuple(slots[:2]) or ((_DEFAULT_SIGNER, "", None),)


def _layout(value: str | None) -> str:
    """A stored design name; anything unknown (an older row) draws the classic design."""
    return value if value in LAYOUTS else "classic"


def design_for(db: Session, template_id: int | None) -> CertificateDesign:
    """The design of the template a certificate was issued under (by id, so a rename never changes it); the default
    template's design when it has none, and the built-in default design when even that row is missing."""
    default = repo.default_template(db)
    t = repo.template_by_id(db, template_id) if template_id is not None else None
    t = t or default
    if t is None:
        return CertificateDesign()
    colors = tuple(t.colors[:3]) if isinstance(t.colors, list) and len(t.colors) >= 3 else CertificateDesign().colors
    # Compared by certificate_id, not by the is_default mark: editing the default moves the mark to its new version, but a
    # certificate issued under an earlier version of it is still a default certificate.
    is_default = default is not None and t.certificate_id == default.certificate_id
    return CertificateDesign(
        logo=t.logo or DEFAULT_LOGO, background_image=t.background_image, colors=colors,
        title_text=t.title_text or DEFAULT_TITLE, intro_text=t.intro_text or DEFAULT_INTRO,
        show_pass_score=bool(t.show_pass_score), signers=_signers(t), layout=_layout(t.layout), tenant_logo=t.tenant_logo or None,
        is_default=is_default, certificate_id=t.certificate_id,
    )


def detail_out(db: Session, cert: LmsCertificate, design: CertificateDesign | None = None) -> CertificateDetailOut:
    """An issued (or sample) certificate and its template's design: everything the frontends draw it from, on screen
    and in the downloaded PDF (the template's Kanvas logo top-left; top-right the template's own tenant logo, or none).
    The default template has no tenant logo of its own: top-right is the logo of the tenant's brand (kan.brands.logo_url), or
    nothing when the brand has none."""
    d = design or design_for(db, cert.certificate_templates_id)

    def url(value: str | None) -> str | None:  # a picture of the template, as its route
        return certificate_images.url_of(d.certificate_id, value)

    if d.is_default:
        tenant_logo_url = branding.default_certificate_logo_url(db, cert.tenant_id)
    else:
        tenant_logo_url = url(d.tenant_logo) if d.tenant_logo else None
    return CertificateDetailOut(
        number=cert.number, learner_name=cert.learner_name, course_name=cert.course_name,
        score=None if cert.score is None else float(cert.score), issued_at=cert.issued_at, valid_until=cert.valid_until,
        # the company default logo is a course cover (course_covers.read_default_logo), given by its file name
        logo=course_covers.read_default_logo() if d.logo == DEFAULT_LOGO else url(d.logo), background_image=url(d.background_image),
        colors=list(d.colors), title_text=d.title_text, intro_text=d.intro_text, show_pass_score=d.show_pass_score,
        signers=[CertificateSignerOut(title=title, name=name, image=url(image)) for title, name, image in d.signers],
        layout=d.layout,
        tenant_logo_url=tenant_logo_url,
    )


def certificate_valid_until(db: Session, tenant_id: int, course: Course, issued: date) -> date | None:
    """Tenant setting (when the tenant has one) wins over the course's own validity; 0/None = never expires (a course
    whose validity was cleared shows "No expiry", and its certificates have none)."""
    months = settings_service.load(db, tenant_id).cert_valid_months
    if months is None:
        months = course.cert_valid_months
    return add_months(issued, months) if months and months > 0 else None


def number_prefix(db: Session, tenant_id: int) -> str:
    """What a certificate number starts with: the tenant's code (upper case), e.g. SAGARSOFT. The code is never cut:
    certificates.number is 80 characters, which holds the longest code (40) with everything that follows."""
    # a code with spaces (ACME 01) is written with hyphens (ACME-01), so a number never has a space in it
    return "-".join(repo.tenant_code(db, tenant_id).split()).upper() or "CERT"


def issue_certificate(db: Session, enrollment: Enrollment, user: LmsUser, course: Course, score: float | None) -> tuple[LmsCertificate, bool]:
    """Returns (certificate, newly_issued). Safe under concurrency: ON CONFLICT (enrollment_id) DO NOTHING."""
    now = utcnow()
    # A Kanvas course issues the tenant's certificate, a course the tenant made issues its own (certificate_id_for).
    template_id = certificate_template_ref.current_template_id(db, course, enrollment.tenant_id)
    new_id = repo.insert_if_absent(
        db,
        dict(
            tenant_id=enrollment.tenant_id, enrollment_id=enrollment.id, user_id=user.id, course_id=course.id,
            number=f"pending-{enrollment.id}", learner_name=user.name[:150], course_name=course.name[:200],
            certificate_templates_id=template_id, score=None if score is None else Decimal(str(round(score, 2))),
            valid_until=certificate_valid_until(db, enrollment.tenant_id, course, now.date()), is_active=True, issued_at=now,
            created_at=now, modified_at=now, created_by=user.id, updated_by=user.id,
        ),
    )
    if new_id is not None:
        prefix = number_prefix(db, enrollment.tenant_id)
        repo.set_number(db, new_id, f"{prefix}-{enrollment.tenant_id:04d}-{now:%Y%m}-{new_id:06d}")
    cert = repo.by_enrollment(db, enrollment.id)
    repo.reload(db, cert)
    return cert, new_id is not None
