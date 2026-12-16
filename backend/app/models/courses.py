"""Course catalogue tables: SCORM packages, course categories, courses, their modules and quiz questions."""
from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    Uuid,
    and_,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..core.constants import DEFAULT_CERT_VALID_MONTHS, DEFAULT_COMPLETION_MESSAGE
from ..core.database import ActiveLabel, AuditedBase
from ..core.enums import CourseApprovalStatus, enum_column
from .certificates import CertificateTemplate


class ScormPackage(AuditedBase):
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


class CourseCategory(ActiveLabel, AuditedBase):
    """The course categories (Admin Panel > Course Categories): what a course is tagged with, by name (Course.category).
    Renaming a category renames it on its courses; a switched-off one is no longer offered."""

    __tablename__ = "course_categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)


class Grade(ActiveLabel, AuditedBase):
    """The grades a course can be meant for (Course.grades holds the names)."""

    __tablename__ = "grades"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(30), unique=True)


class Band(ActiveLabel, AuditedBase):
    """The bands a course can be meant for (Course.bands holds the names)."""

    __tablename__ = "bands"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(30), unique=True)


class JobTitle(ActiveLabel, AuditedBase):
    """A designation of the bands and grades chart: the organisation (Tech / Support), band and grade it sits in."""

    __tablename__ = "job_titles"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    org: Mapped[str] = mapped_column(String(10))
    band_id: Mapped[int] = mapped_column(ForeignKey("bands.id"))
    grade_id: Mapped[int] = mapped_column(ForeignKey("grades.id"))


class Course(ActiveLabel, AuditedBase):
    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    # The name of a course_categories row. Kept as text; services/categories.py carries a rename over to the courses.
    category: Mapped[str] = mapped_column(String(200), index=True)
    # Who the course is for (services/audience.py). audience_org NULL = Tech and Support; audience_cells holds the ticked
    # boxes of the chart as "<band id>:<grade id>", empty = every band and grade. `bands` / `grades` are their names.
    audience_org: Mapped[str | None] = mapped_column(String(10), nullable=True)
    audience_cells: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # Stored as plain text (matches every other "enum" column in this codebase - see e.g. `type`
    # below); the API schema types it as a Literal (CourseLevel) so it round-trips as an enum in code.
    level: Mapped[str | None] = mapped_column(String(20), nullable=True)
    description: Mapped[str] = mapped_column(Text, default="")
    scorm_package_id: Mapped[str | None] = mapped_column(ForeignKey("scorm_packages.id"), nullable=True, unique=True)

    # Manual content-authoring fields (set via the "New Course" manual-entry form).
    # All nullable: they were added after the initial schema.
    cover_image: Mapped[str | None] = mapped_column(String(80), nullable=True)  # filename under course_covers_dir
    pass_score: Mapped[int | None] = mapped_column(Integer, nullable=True, default=70)
    duration_hours: Mapped[float | None] = mapped_column(nullable=True)
    quiz_question_count: Mapped[str | None] = mapped_column(String(20), nullable=True)  # a number, or blank/"all"
    cert_valid_months: Mapped[int | None] = mapped_column(Integer, nullable=True, default=DEFAULT_CERT_VALID_MONTHS)
    # The course's certificate, by CertificateTemplate.certificate_id: the one uuid every version of a template shares, so
    # editing (versioning) a template never needs the course touched; it shows/issues the version that is_current.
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

    # Approval (services/course_approvals.py). A course that is not approved is never Active, so learners never see it.
    # `approval_requested_at` stays NULL for courses that needed no approval. The requester is `created_by`.
    approval_status: Mapped[CourseApprovalStatus] = mapped_column(
        enum_column(CourseApprovalStatus, 10), default=CourseApprovalStatus.APPROVED, server_default="approved"
    )
    approval_requested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    approved_by: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # who decided: approved or rejected
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    rejection_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)

    scorm: Mapped[ScormPackage | None] = relationship(lazy="joined")
    # The CURRENT version of the course's certificate. Joined, like `scorm`: course lists show the template's name, and this
    # keeps that to one query. Read-only: a course is pointed at a certificate by setting `certificate_id`.
    template: Mapped["CertificateTemplate | None"] = relationship(
        "CertificateTemplate",
        primaryjoin=lambda: and_(Course.certificate_id == CertificateTemplate.certificate_id, CertificateTemplate.is_current.is_(True)),
        foreign_keys=lambda: [CertificateTemplate.certificate_id],
        viewonly=True,
        uselist=False,
        lazy="joined",
    )


class CourseModule(ActiveLabel, AuditedBase):
    """A content unit within a course (LMS Content > Modules tab)."""

    __tablename__ = "course_modules"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    order: Mapped[int] = mapped_column(Integer, default=1)
    title: Mapped[str] = mapped_column(String(200))
    type: Mapped[str] = mapped_column(String(20), default="text")  # text | image | video | document | hybrid | scorm
    duration: Mapped[str | None] = mapped_column(String(40), nullable=True)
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


class QuizQuestion(AuditedBase):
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
