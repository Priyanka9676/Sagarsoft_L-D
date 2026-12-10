"""Which certificate template a course or an issued certificate points at.

A template is a *certificate* (CertificateTemplate.certificate_id, a uuid) that has one or more *versions*: rows that share
that certificate_id and differ by id and `version`. Exactly one version is is_current, and editing a template adds a new
version instead of changing the row (see new_version). `is_active` (the base column) is the Active / Inactive switch.
- A course stores the certificate_id (Course.certificate_id), so it always draws the current version and an edit never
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
# (The API calls the switch `status`; the column is is_active.)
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


def current_version(db: Session, certificate_id: uuid.UUID) -> CertificateTemplate | None:
    """The current (is_current) version of a certificate, or None when there is none."""
    return repo.current_version(db, certificate_id)


def display_name(db: Session, certificate_id: uuid.UUID | None) -> str | None:
    """The name of a certificate's current template, for a screen that cannot look it up itself. None for the default
    template and for an unknown certificate: screens show their own default label then."""
    template = current_version(db, certificate_id) if certificate_id is not None else None
    return None if template is None or template.is_default else template.name


def current_template_id(db: Session, course: Course) -> int | None:
    """The id (primary key) of the current version of the course's certificate: what a certificate issued today is stored
    with. No certificate (or one with no current version) uses the default template. None only when there is no default
    template either."""
    certificate_id = course.certificate_id
    template = current_version(db, certificate_id) if certificate_id is not None else None
    return template.id if template is not None else default_template_id(db)


def checked_new_name(db: Session, template: CertificateTemplate, name: str) -> str:
    """The trimmed name a template may be renamed to, or an error. Names are unique among the CURRENT templates, in any
    case; an earlier version that was replaced (is_current false) never clashes, so a new version may keep its name. The template's own name, even in another case, is not a clash. The default template may be renamed like
    any other (courses find it by its is_default mark, never by name); only it may carry the reserved default name, so no
    other template may take that name."""
    name = name.strip()
    if not name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a template name")
    if name == template.name:
        return name
    if not template.is_default and name.lower() == DEFAULT_TEMPLATE_NAME.lower():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That name is kept for courses without a template. Use a different name.")
    if repo.current_name_taken(db, name, other_than=template.certificate_id):
        raise HTTPException(status.HTTP_409_CONFLICT, f"A certificate template named '{name}' already exists. Use a different name.")
    return name


def name_taken(db: Session, name: str) -> bool:
    """Whether a CURRENT template already has this name, in any case: the check a NEW template's name goes through (the
    database does not keep names unique, as a template's versions share one)."""
    return repo.current_name_taken(db, name)


def requested(db: Session, certificate_id: uuid.UUID | None) -> CertificateTemplate | None:
    """The template (its current version) a request names by certificate_id. None when the request names none. A
    certificate_id that matches no current template is a 422."""
    if certificate_id is None:
        return None
    template = current_version(db, certificate_id)
    if template is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That certificate template is not available. Please pick one from the list.")
    return template


def changes_design(fields_set: set[str]) -> bool:
    """Whether an update body changes the template itself (anything but its status and the reason for a status change).
    Only those updates make a new version; a status switch is applied to the row in place."""
    return bool(fields_set - _STATUS_ONLY)


# The columns a new version starts with, copied from the version it replaces (the request's changes are applied on top).
_VERSIONED_COLUMNS = (
    "name", "logo", "background_image", "colors", "signatures", "is_active", "title_text", "intro_text", "show_pass_score",
    "signature_details", "layout", "tenant_logo",
)


def _apply(template: CertificateTemplate, changes: dict) -> None:
    """Sets the changed columns; the API's `status` ("Active" / "Inactive") is the is_active column."""
    for column, value in changes.items():
        if column == "status":
            template.is_active = value == "Active"
        else:
            setattr(template, column, value)


def apply_update(db: Session, template: CertificateTemplate, fields_set: set[str], changes: dict) -> CertificateTemplate:
    """Applies an update body: a change to the template itself makes a new version (new_version) and returns it; a switch of
    status alone is applied to the row in place (and returns the same row). The default template's design may be edited, but
    its status is never switched."""
    if changes_design(fields_set):
        return new_version(db, template, changes)
    assert_not_default(template)
    _apply(template, changes)
    return template


def new_version(db: Session, old: CertificateTemplate, changes: dict) -> CertificateTemplate:
    """Edits a template by versioning it, inside the caller's transaction (the caller commits; if anything here raises, the
    caller's rollback undoes all of it):
    - only the current version may be edited. Every version of the certificate is retired (is_current false: they are
      history now) and a NEW row is added with the same certificate_id, the next version number, a new id and is_current
      true; it carries the old row's columns with `changes` applied on top;
    - the default template is versioned like any other: the is_default mark moves to the new row (the database allows one
      marked row only), and it never has a logo of its own: a certificate draws the brand logo there;
    - courses are not touched (they point at the certificate_id, which is unchanged) and neither are issued certificates (they
      point at the old row's id).
    Returns the new version."""
    repo.lock(db, old)  # two edits at once: the second waits, then sees the old version already replaced
    if old.is_default and changes.get("tenant_logo"):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "The default certificate template shows the brand logo, so a logo cannot be uploaded for it.",
        )
    if not old.is_current:
        raise HTTPException(status.HTTP_409_CONFLICT, "This certificate template was just changed by someone else. Reload and try again.")
    latest = repo.latest_version(db, old.certificate_id) or old.version
    was_default = old.is_default is True
    # Retire every version of this certificate, not only the one being edited, so a stray second current row (a hand
    # edit, say) can never survive an edit: afterwards the new row is the only current one. The bulk UPDATE skips the ORM
    # session, so the edited row is retired through it too and the session is told about the change.
    repo.retire_versions(db, old.certificate_id)
    new = CertificateTemplate(
        **{column: copy.deepcopy(getattr(old, column)) for column in _VERSIONED_COLUMNS},
        certificate_id=old.certificate_id, version=latest + 1, is_current=True, is_default=was_default,
    )  # the UPDATE has already run, so the one-default index never sees two marked rows
    _apply(new, changes)
    if was_default:
        new.tenant_logo = None
    repo.add(db, new)
    try:
        db.flush()
    except IntegrityError:  # another edit took the same version number at the same moment
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "This certificate template was just changed by someone else. Reload and try again.")
    return new
