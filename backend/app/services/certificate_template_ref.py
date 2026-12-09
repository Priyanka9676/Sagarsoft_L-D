"""Which certificate template a course or an issued certificate points at.

A template is a *certificate* (CertificateTemplate.certificate_id, a uuid) that has one or more *versions*: rows that share
that certificate_id and differ by id and `version`. Exactly one version is is_active, and editing a template adds a new
version instead of changing the row (see new_version).
- A course stores the certificate_id (Course.certificate_id), so it always draws the active version and an edit never
  needs the course touched; renaming a template orphans nothing either.
- An issued certificate stores the primary key (id) of the version it was issued under, so a learner keeps the certificate
  they were given however the template is edited afterwards.

A request names a template by its certificate_id only; the name is only ever given when a template itself is created.
"""
import copy
import uuid

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import CertificateTemplate, Course
from ..repositories import certificate_templates as repo

DEFAULT_TEMPLATE_NAME = "Default (no template)"  # the row a course without a template of its own points at

# What an update that is only a switch of status (activate / deactivate, with its reason) sends: it changes the row in place.
_STATUS_ONLY = {"status", "reason"}


def default_template_id(db: Session) -> int | None:
    """The default template's id: the one row marked is_default, and only that (never found by name). None when no row is
    marked (the certificate then draws the built-in default design)."""
    return repo.default_template_id(db)


def default_certificate_id(db: Session) -> uuid.UUID | None:
    """The default template's certificate_id (what a course without a template of its own is saved with)."""
    return repo.default_certificate_id(db)


def assert_not_default(template: CertificateTemplate) -> None:
    """The default template is what every course without a template of its own draws, so it can be edited but never
    switched off: a status change of it is refused."""
    if template.is_default is True:
        raise HTTPException(status.HTTP_409_CONFLICT, "The default certificate template cannot be deactivated.")


def active_version(db: Session, certificate_id: uuid.UUID) -> CertificateTemplate | None:
    """The current (is_active) version of a certificate, or None when there is none."""
    return repo.active_version(db, certificate_id)


def tenant_certificate_id(db: Session, tenant_id: int | None) -> uuid.UUID | None:
    """The certificate_id Super Admin gave a tenant (Tenant.certificate_id): the certificate its Kanvas (catalog) courses
    issue. NULL, or no tenant, is the default template's certificate_id."""
    certificate_id = repo.tenant_certificate_id(db, tenant_id) if tenant_id is not None else None
    return certificate_id if certificate_id is not None else default_certificate_id(db)


def display_name(db: Session, certificate_id: uuid.UUID | None) -> str | None:
    """The name of a certificate's active template, for a screen that cannot look it up itself (a tenant sees only its own
    templates). None for the default template and for an unknown certificate: screens show their own default label then."""
    template = active_version(db, certificate_id) if certificate_id is not None else None
    return None if template is None or template.is_default else template.name


def certificate_id_for(db: Session, course: Course, tenant_id: int | None = None) -> uuid.UUID | None:
    """Which certificate a course issues and previews for a tenant. A course Super Admin made (is_tenant_creation false) uses
    the TENANT's certificate_id; a course the tenant made itself (is_tenant_creation true) uses the COURSE's own. Without a
    tenant (the platform's own learners) the course's own is used."""
    if tenant_id is not None and not course.is_tenant_creation:
        return tenant_certificate_id(db, tenant_id)
    return course.certificate_id


def current_template_id(db: Session, course: Course, tenant_id: int | None = None) -> int | None:
    """The id (primary key) of the version of the certificate (see certificate_id_for) that is active now: what a certificate
    issued today is stored with. No certificate (or one with no active version) uses the default template. None only when
    there is no default template either."""
    certificate_id = certificate_id_for(db, course, tenant_id)
    template = active_version(db, certificate_id) if certificate_id is not None else None
    return template.id if template is not None else default_template_id(db)


def checked_new_name(db: Session, template: CertificateTemplate, name: str) -> str:
    """The trimmed name a template may be renamed to, or an error. Names are unique among the ACTIVE templates of the same
    owner (a tenant's own, or the Kanvas ones), in any case; an earlier version that was replaced (is_active false) never clashes, so a new version may
    keep its name. The template's own name, even in another case, is not a clash. The default template may be renamed like
    any other (courses find it by its is_default mark, never by name); only it may carry the reserved default name, so no
    other template may take that name."""
    name = name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a template name")
    if name == template.name:
        return name
    if not template.is_default and name.lower() == DEFAULT_TEMPLATE_NAME.lower():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That name is kept for courses without a template. Use a different name.")
    owner = template.tenant_id if template.is_tenant_creation else None
    if repo.active_name_taken(db, name, owner, other_than=template.certificate_id):
        raise HTTPException(status.HTTP_409_CONFLICT, f"A certificate template named '{name}' already exists. Use a different name.")
    return name


def name_taken(db: Session, name: str, tenant_id: int | None = None) -> bool:
    """Whether an ACTIVE template of the same owner already has this name, in any case: the check a NEW template's name goes
    through (the database no longer keeps names unique, as a template's versions share one). tenant_id is the tenant that
    is creating it; None is the Kanvas Certificates page."""
    return repo.active_name_taken(db, name, tenant_id)


def requested(db: Session, certificate_id: uuid.UUID | None) -> CertificateTemplate | None:
    """The template (its active version) a request names by certificate_id. None when the request names none. A
    certificate_id that matches no active template is a 422."""
    if certificate_id is None:
        return None
    template = active_version(db, certificate_id)
    if template is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That certificate template is not available. Please pick one from the list.")
    return template


def changes_design(fields_set: set[str]) -> bool:
    """Whether an update body changes the template itself (anything but its status and the reason for a status change).
    Only those updates make a new version; a status switch is applied to the row in place."""
    return bool(fields_set - _STATUS_ONLY)


# The columns a new version starts with, copied from the version it replaces (the request's changes are applied on top).
_VERSIONED_COLUMNS = (
    "name", "logo", "background_image", "colors", "signatures", "status", "title_text", "intro_text", "show_pass_score",
    "signature_details", "layout", "tenant_logo", "tenant_id", "is_tenant_creation",
)


def apply_update(db: Session, template: CertificateTemplate, fields_set: set[str], changes: dict) -> CertificateTemplate:
    """Applies an update body: a change to the template itself makes a new version (new_version) and returns it; a switch of
    status alone is applied to the row in place (and returns the same row). The default template's design may be edited, but
    its status is never switched."""
    if changes_design(fields_set):
        return new_version(db, template, changes)
    assert_not_default(template)
    for column, value in changes.items():
        setattr(template, column, value)
    return template


def new_version(db: Session, old: CertificateTemplate, changes: dict) -> CertificateTemplate:
    """Edits a template by versioning it, inside the caller's transaction (the caller commits; if anything here raises, the
    caller's rollback undoes all of it):
    - only an active version may be edited. Every version of the certificate is switched off (is_active false: they are
      history now) and a NEW row is added with the same certificate_id, the next version number, a new id and is_active
      true; it carries the old row's columns with `changes` applied on top;
    - the default template is versioned like any other: the is_default mark moves to the new row (the database allows one
      marked row only), and it never has a tenant logo of its own: a certificate draws the tenant's brand logo there;
    - courses are not touched (they point at the certificate_id, which is unchanged) and neither are issued certificates (they
      point at the old row's id).
    Returns the new version."""
    repo.lock(db, old)  # two edits at once: the second waits, then sees the old version already replaced
    if old.is_default and changes.get("tenant_logo"):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "The default certificate template shows each tenant's brand logo, so a tenant logo cannot be uploaded for it.",
        )
    if not old.is_active:
        raise HTTPException(status.HTTP_409_CONFLICT, "This certificate template was just changed by someone else. Reload and try again.")
    latest = repo.latest_version(db, old.certificate_id) or old.version
    was_default = old.is_default is True
    # Switch off every version of this certificate, not only the one being edited, so a stray second active row (a hand
    # edit, say) can never survive an edit: afterwards the new row is the only active one. The bulk UPDATE skips the ORM
    # session, so the edited row is switched off through it too and the session is told about the change.
    repo.deactivate_versions(db, old.certificate_id)
    new = CertificateTemplate(
        **{column: copy.deepcopy(getattr(old, column)) for column in _VERSIONED_COLUMNS},
        certificate_id=old.certificate_id, version=latest + 1, is_active=True, is_default=was_default,
    )  # the UPDATE has already run, so the one-default index never sees two marked rows
    for column, value in changes.items():
        setattr(new, column, value)
    if was_default:
        new.tenant_logo = None
    repo.add(db, new)
    try:
        db.flush()
    except IntegrityError:  # another edit took the same version number at the same moment
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "This certificate template was just changed by someone else. Reload and try again.")
    return new
