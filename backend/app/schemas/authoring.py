"""Request/response models for course authoring (create course, modules, quiz)."""
from uuid import UUID

from pydantic import Field

# The field rules (title, description, outcomes, quiz count, ...) are shared with Kanvas so both validate identically.
from .courses import ModuleType, QuizQuestionIn, _ModuleRules
from .common import CamelModel, UtcDateTime


class CertificateTemplateChoice(CamelModel):
    id: int  # the active version's id
    certificate_id: UUID  # what a course is saved with (shared by every version of the template)
    name: str
    is_default: bool = False  # the course form pre-selects the choice that has this


class ChartRow(CamelModel):
    id: int
    name: str


class ChartTitle(CamelModel):
    name: str
    org: str
    band_id: int
    grade_id: int


class AudienceChart(CamelModel):
    """The bands and grades chart: a course is ticked for boxes of it (only boxes with a job title exist)."""
    bands: list[ChartRow]
    grades: list[ChartRow]
    titles: list[ChartTitle]


class AuthoringOptionsOut(CamelModel):
    """The choice-lists the course form is built from: its Category select, and its Certificate Template select (the
    active templates). Each choice carries its id, which is what a course is saved with. The catalog
    fields: the fixed levels and delivery modes, the bands and grades chart, and as suggestions the languages and
    keywords the courses already use (any other value may be typed)."""
    category_types: list[str]
    certificate_template_options: list[CertificateTemplateChoice] = []
    levels: list[str] = []
    delivery_modes: list[str] = []
    language_options: list[str] = []
    audience: AudienceChart
    keyword_options: list[str] = []


class CoverUploadOut(CamelModel):
    """The stored cover filename; send it as `coverImage` when creating the course."""
    cover_image: str


class MediaUploadOut(CamelModel):
    """The stored media filename; send it as `media` when creating the module."""
    media: str


class ScormModuleOut(CamelModel):
    id: str
    title: str
    href: str


class ScormUploadOut(CamelModel):
    """A processed SCORM package; send `packageId` as `scormPackage` when creating a `scorm` module."""
    package_id: str
    title: str
    version: str
    launch_file: str
    modules: list[ScormModuleOut]  # every launchable SCO found in the manifest, in order
    size_bytes: int
    file_count: int


class TenantCourseOut(CamelModel):
    id: int
    code: str
    name: str
    category: str
    level: str | None = None
    description: str = ""
    cover_image: str | None = None
    pass_score: int | None = None
    duration_hours: float | None = None
    # The course SETTING ("all" / a number / blank). Named like the course list's field, because the list's
    # `quizQuestionCount` is the real number of questions; the create/edit BODY keeps Kanvas' name `quizQuestionCount`.
    quiz_questions_per_attempt: str | None = Field(default=None, validation_alias="quiz_question_count")
    cert_valid_months: int | None = None
    completion_message: str | None = None
    learning_outcomes: list[str] = []
    certificate_id: UUID | None = None  # the course's own certificate (same value as course_certificate_id)
    # Both certificates, like the course list's (see CourseOut): this course issues the course's own when is_tenant_creation
    # is true and the tenant's otherwise. Filled by the route, as the tenant's is not a column of the course.
    course_certificate_id: UUID | None = None
    tenant_certificate_id: UUID | None = None
    tenant_certificate_name: str | None = None
    status: str
    approval_status: str = "approved"  # "draft": saved, not yet sent for approval
    is_tenant_creation: bool = True  # one organisation: every course was made here (as the course list says)
    tenant_creator_id: int | None = None
    instructor_name: str | None = None
    keywords: list[str] = []
    bands: list[str] = []
    grades: list[str] = []
    audience_org: str | None = None
    audience_cells: list[str] = []
    delivery_mode: str | None = None
    language: str | None = None
    enrollment_open: bool = True
    published_at: UtcDateTime | None = None


class TenantModuleIn(_ModuleRules, CamelModel):
    """One module of a course. The course comes from the URL; status is always Active."""
    order: int = Field(default=1, ge=1, le=9999)
    title: str = Field(min_length=1, max_length=200)
    type: ModuleType = "text"
    duration: str | None = Field(default=None, max_length=40)  # minutes
    content: str = Field(default="", max_length=200_000)  # rich-text HTML
    media: str | None = Field(default=None, max_length=80)  # filename returned by POST /uploads/media
    scorm_package: str | None = None  # packageId returned by POST /uploads/scorm


class TenantModuleOut(CamelModel):
    id: int
    course_id: int
    order: int
    title: str
    type: str
    duration: str | None = None
    status: str
    content: str = ""
    media: str | None = None
    scorm_package: str | None = None
    launch_file: str | None = None
    scorm_title: str | None = None
    scorm_version: str | None = None


class TenantQuizQuestionIn(QuizQuestionIn):
    """Same fields and rules as the Kanvas question; the course comes from the URL, so `courseId` is optional here
    and ignored."""
    course_id: int | None = None


class TenantQuizQuestionOut(CamelModel):
    id: int
    course_id: int
    course: str
    module_id: int | None = None  # null = final assessment
    module: str | None = None
    type: str
    category: str
    text: str
    options: list[str]
    correct_index: int
    correct_indices: list[int]
    marks: int
    explanation: str
