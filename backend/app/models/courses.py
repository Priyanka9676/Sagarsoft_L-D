"""Course catalogue tables: SCORM packages, course categories, courses, their modules and quiz questions."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    and_,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.constants import DEFAULT_CERT_VALID_MONTHS, DEFAULT_COMPLETION_MESSAGE
from ..core.database import Base
from ..core.utils import utcnow
from .certificates import CertificateTemplate


class ScormPackage(Base):
    """An extracted SCORM 1.2 package on disk (scorm_dir/<id>/). Attached to at most one course."""

    __tablename__ = "scorm_packages"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # uuid4, also the directory name
    title: Mapped[str] = mapped_column(String(300), default="")
    version: Mapped[str] = mapped_column(String(10), default="1.2")
    launch_file: Mapped[str] = mapped_column(String(600))  # == modules[0]["href"]; kept for API/back-compat
    # Every launchable SCO in the manifest, in document order: [{"id", "title", "href"}, ...]. A package
    # with one index.html (one manifest <item>) has exactly one entry here - same as always. A package
    # with its own index.html per module (several <item>s) has one entry per module. See services/scorm.py.
    modules: Mapped[list[dict]] = mapped_column(JSON, default=list, server_default="[]")
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    file_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class CourseCategory(Base):
    """Master list of course categories (LMS Content > Course Categories page), managed there (add/edit/
    deactivate) - a course itself is only ever tagged with one of the 4 types directly (Course.category),
    not one of these specific rows; this is purely the reference taxonomy shown on that page.

    `type` groups a category into one of the 4 top-level lenses of the capability framework
    (Organization-wide / Function-based / Role-based / Industry and sector - see constants.CATEGORY_TYPES);
    `code` is that framework's short id for the category (e.g. "A1", "C2"), shown next to its name.
    `description` is this specific category's own blurb. `code`/`description` are
    optional free text; `type` is always set - enforced by the management form requiring it on create,
    same as every other required column here that was NOT NULL from this table's first migration."""

    __tablename__ = "course_categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    status: Mapped[str] = mapped_column(String(10), default="Active")
    type: Mapped[str] = mapped_column(String(30), index=True)
    code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)


class Course(Base):
    __tablename__ = "courses"
    # A code is unique per owner: among Kanvas's own courses (tenant_creator_id NULL, which NULLS NOT DISTINCT makes compare
    # equal) and among each tenant's own. Two tenants, or a tenant and Kanvas, may use the same code. PostgreSQL 15+.
    __table_args__ = (
        UniqueConstraint("tenant_creator_id", "code", name="uq_courses_owner_code", postgresql_nulls_not_distinct=True),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20))
    name: Mapped[str] = mapped_column(String(200))
    # One of the 4 capability-framework types (constants.CATEGORY_TYPES) - stored as plain text (matches
    # every other "enum" column here, e.g. `level`/`status` below); the API schema types it as a Literal
    # so it round-trips as an enum in code. Deliberately NOT a FK to course_categories: that table's rows
    # are the framework's detailed sub-categories (A1, B2, ...), one level more specific than a course is
    # tagged with - see the Course Categories browse page, which reads from course_categories instead.
    category: Mapped[str] = mapped_column(String(30), index=True)
    # Stored as plain text (matches every other "enum" column in this codebase - see e.g. `type`/`status`
    # below); the API schema types it as a Literal (CourseLevel) so it round-trips as an enum in code.
    level: Mapped[str | None] = mapped_column(String(20), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    price: Mapped[int] = mapped_column(Integer, default=0)
    type: Mapped[str] = mapped_column(String(10), default="Free")
    status: Mapped[str] = mapped_column(String(10), default="Active")
    lms_course_id: Mapped[str] = mapped_column(String(40), unique=True)
    scorm_package_id: Mapped[str | None] = mapped_column(ForeignKey("scorm_packages.id"), nullable=True, unique=True)

    # Manual content-authoring fields (set via the "New Course" manual-entry form).
    # All nullable: they were added after the initial schema.
    cover_image: Mapped[str | None] = mapped_column(String(80), nullable=True)  # filename under course_covers_dir
    pass_score: Mapped[int | None] = mapped_column(Integer, nullable=True, default=70)
    duration_hours: Mapped[float | None] = mapped_column(nullable=True)
    quiz_question_count: Mapped[str | None] = mapped_column(String(20), nullable=True)  # a number, or blank/"all"
    cert_valid_months: Mapped[int | None] = mapped_column(Integer, nullable=True, default=DEFAULT_CERT_VALID_MONTHS)
    # The course's certificate, by CertificateTemplate.certificate_id: the one uuid every version of a template shares, so
    # editing (versioning) a template never needs the course touched; it shows/issues the version that is_active.
    # NULL (a course the backfill could not match) draws the default design.
    certificate_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    completion_message: Mapped[str | None] = mapped_column(
        Text, nullable=True, default=DEFAULT_COMPLETION_MESSAGE, server_default=DEFAULT_COMPLETION_MESSAGE
    )
    # Bullet points for a course card's "What you'll learn" checklist (see CoursePreviewModal.tsx on the
    # frontend) - written by an admin, not inferred from modules, so it says what the course actually
    # teaches rather than just restating module titles.
    learning_outcomes: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")

    # Course catalog (Self-Service > Course Catalog: GET /lms/courses/search). All optional, so a course saved before they
    # existed is still found by its title, code and description. See sql_change_scripts/04-12-2026/course_catalog_search.sql.
    instructor_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    # Free-text tags, each a JSON list of strings (searched as text, filtered by exact value): what the course is about,
    # and the employee bands and grades it is meant for.
    keywords: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    bands: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    grades: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    delivery_mode: Mapped[str | None] = mapped_column(String(30), nullable=True)  # one of constants.DELIVERY_MODES
    language: Mapped[str | None] = mapped_column(String(40), nullable=True)
    # False: closed for enrollment - no new batch can be scheduled for the course (it stays open to the learners it has).
    enrollment_open: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # When the course was first made Active (published). NULL for courses published before this column existed and
    # never approved through the old approval flow; the catalog lists those after the dated ones when sorting by date.
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Approval workflow: a Support Admin's course starts "pending" and is invisible outside the approval
    # queue until a Super Admin approves it (see routers/courses.py). Existing rows predate this and are
    # backfilled to "approved" (server_default) so nothing already live is hidden by the migration.
    approval_status: Mapped[str] = mapped_column(String(20), default="approved", server_default="approved", index=True)
    created_by: Mapped[int | None] = mapped_column(nullable=True)  # no longer filled in
    approved_by: Mapped[int | None] = mapped_column(nullable=True)  # no longer filled in
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Tenant-authored courses (created from the tenant LMS, no approval flow). Platform courses keep the defaults:
    # False / NULL. A tenant course is also linked to its tenant through a kan.tenant_courses row (source="assigned"); is_tenant_creation is what marks it as the tenant's own.
    is_tenant_creation: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    tenant_creator_id: Mapped[int | None] = mapped_column(ForeignKey("tenants.id"), nullable=True, index=True)

    scorm: Mapped[ScormPackage | None] = relationship(lazy="joined")
    # The ACTIVE version of the course's certificate. Joined, like `scorm`: course lists show the template's name, and this
    # keeps that to one query. Read-only: a course is pointed at a certificate by setting `certificate_id`.
    template: Mapped["CertificateTemplate | None"] = relationship(
        "CertificateTemplate",
        primaryjoin=lambda: and_(Course.certificate_id == CertificateTemplate.certificate_id, CertificateTemplate.is_active.is_(True)),
        foreign_keys=lambda: [CertificateTemplate.certificate_id],
        viewonly=True,
        uselist=False,
        lazy="joined",
    )


class CourseModule(Base):
    """A content unit within a course (LMS Content > Modules tab)."""

    __tablename__ = "course_modules"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    order: Mapped[int] = mapped_column(Integer, default=1)
    title: Mapped[str] = mapped_column(String(200))
    type: Mapped[str] = mapped_column(String(20), default="text")  # text | image | video | document | hybrid | scorm
    duration: Mapped[str | None] = mapped_column(String(40), nullable=True)
    status: Mapped[str] = mapped_column(String(10), default="Active")
    # The module's own authored body (rich-text HTML from the admin's editor).
    content: Mapped[str] = mapped_column(Text, default="", server_default="")
    # Filename of an uploaded image/video/document attachment, when the module's type calls for one.
    media: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # A "scorm" module's own package - same table/upload/player as a course's (Course.scorm_package_id),
    # just attached one level down. A package is playable by its id alone (routers/scorm.py, scorm_progress
    # keys off package_id, not course_id), so nothing about launching/tracking it needed to change - only
    # attaching it here instead of (or as well as) on the course. Deliberately not tied to a course's quiz
    # or certificate template: those stay course-level concepts, so a SCORM module is lighter-weight by
    # construction - certificates.issue_if_earned only ever looks at Course.scorm_package_id.
    scorm_package_id: Mapped[str | None] = mapped_column(ForeignKey("scorm_packages.id"), nullable=True, unique=True)

    course: Mapped[Course] = relationship(lazy="joined")
    scorm: Mapped[ScormPackage | None] = relationship(lazy="joined")


class QuizQuestion(Base):
    """A quiz question attached to a course (LMS Content > Quiz Questions tab)."""

    __tablename__ = "quiz_questions"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    # The module this question belongs to. NULL = the course's certification quiz (the last step of the course).
    module_id: Mapped[int | None] = mapped_column(ForeignKey("course_modules.id"), nullable=True, index=True)
    type: Mapped[str] = mapped_column(String(20), default="single choice")
    category: Mapped[str] = mapped_column(String(80), default="Final Assessment")
    text: Mapped[str] = mapped_column(Text)
    options: Mapped[list[str]] = mapped_column(JSON, default=list)
    correct_index: Mapped[int] = mapped_column(Integer, default=0)
    # Every correct answer of a "multi choice" question (null for the other types, which use `correct_index`).
    correct_indices: Mapped[list[int] | None] = mapped_column(JSON, nullable=True)
    marks: Mapped[int] = mapped_column(Integer, default=1)
    explanation: Mapped[str] = mapped_column(Text, default="", server_default="")

    course: Mapped[Course] = relationship(lazy="joined")
    module: Mapped["CourseModule | None"] = relationship(lazy="joined")
