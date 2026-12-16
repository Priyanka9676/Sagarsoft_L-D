import uuid
from datetime import date
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, field_validator, model_validator

from ..core.enums import BatchStatus, CourseApprovalStatus, EnrollmentStatus, LessonStatus, OverallRating, RequestStatus
from .common import CamelModel, UtcDateTime


class CourseOut(CamelModel):
    id: int
    code: str
    name: str
    category: str
    level: str | None = None
    description: str = ""
    duration_hours: float | None = None
    pass_score: int | None = None
    has_scorm: bool
    module_count: int
    cover_image_url: str | None = None
    # Which certificate the course shows and issues: is_tenant_creation true (the caller's tenant made it) -> the course's own
    # certificate, false (Kanvas made it) -> the tenant's. Both ids are sent so a screen can pick the same way the server does.
    is_tenant_creation: bool = False
    course_certificate_id: uuid.UUID | None = None
    tenant_certificate_id: uuid.UUID | None = None
    # the name of the tenant's certificate (a tenant's template list holds only its own templates); None: the default template
    tenant_certificate_name: str | None = None
    # Course catalog details (see models.Course), so the course form can be prefilled with them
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


class CourseSearchItemOut(CamelModel):
    """One course of the catalog search (GET /lms/courses/search)."""
    id: int
    code: str
    name: str
    category: str
    level: str | None = None
    description: str = ""
    duration_hours: float | None = None
    cover_image_url: str | None = None
    module_count: int = 0
    instructor_name: str | None = None
    keywords: list[str] = []
    bands: list[str] = []
    grades: list[str] = []
    delivery_mode: str | None = None
    language: str | None = None
    enrollment_open: bool = True
    published_at: UtcDateTime | None = None
    # the average overall rating learners of this organisation gave it (1 very poor - 5 excellent, one decimal); None: unrated
    rating: float | None = None
    rating_count: int = 0
    learner_count: int = 0  # popularity: how many of the organisation's learners are or were enrolled
    # the caller's own latest active enrolment in the course (opens it in My Learning); None: not enrolled
    my_enrollment_id: int | None = None
    my_enrollment_status: EnrollmentStatus | None = None
    # the caller's latest request for the course (not the cancelled ones); None: never asked
    my_request_id: int | None = None
    my_request_status: RequestStatus | None = None
    my_request_reason: str | None = None  # why it was rejected
    # only for someone who schedules batches (batch.manage): None for everyone else
    batch_count: int | None = None
    completed_count: int | None = None
    waiting_request_count: int | None = None
    is_tenant_creation: bool = False


class CourseSearchOptionsOut(CamelModel):
    """The catalog's filter choices. Categories, levels and delivery modes are the fixed lists (plus any other value a
    course has); languages, bands and grades are the ones the published courses use."""
    categories: list[str]
    levels: list[str]
    delivery_modes: list[str]
    languages: list[str]
    bands: list[str]
    grades: list[str]
    max_duration_hours: float | None = None  # the longest published course; None when no course has a duration


class ModuleOut(CamelModel):
    id: int
    order: int
    title: str
    type: str
    duration: str | None = None


class CourseDetailOut(CourseOut):
    modules: list[ModuleOut]
    has_final_assessment: bool = False  # the course has final-assessment questions


class ContentModuleOut(ModuleOut):
    has_scorm: bool = False
    scorm_package_id: str | None = None
    content: str = ""  # admin-authored rich-text HTML (read-only preview)
    media_url: str | None = None  # /course-modules/media/<file> on the API origin
    status: str = "Active"  # "Inactive": the course is switched off


class ContentScormOut(CamelModel):
    package_id: str
    title: str
    version: str
    sco_count: int


class ContentCourseOut(CourseOut):
    modules: list[ContentModuleOut]
    scorm: ContentScormOut | None = None
    learning_outcomes: list[str] = []
    quiz_question_count: int = 0  # 0 when the course has no quiz questions
    status: str = "Active"  # "Inactive" appears unless the list was asked for ?status=Active
    approval_status: str = "approved"  # draft | pending | approved | rejected; only an approved course can be Active
    rejection_reason: str | None = None
    # Course settings, so an edit form can be prefilled (read-only everywhere else)
    quiz_questions_per_attempt: str | None = None  # the course setting: "all" / a number / blank (how many a learner draws)
    cert_valid_months: int | None = None
    completion_message: str | None = None


class ContentQuizQuestionOut(CamelModel):
    """A quiz question WITH its answer, for the read-only authoring preview only (never sent to learners)."""
    id: int
    type: str
    category: str
    text: str
    options: list[str]
    correct_index: int
    correct_indices: list[int]  # every correct option (one element unless type is "multi choice"), like Kanvas
    marks: int
    explanation: str = ""
    module_id: int | None = None  # null = final assessment


class BatchFieldsIn(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    start_date: date
    end_date: date
    due_date: date | None = None
    # Either explicit learners (max 5000), or - when empty/omitted - every active user matching location/department
    # / org / band / grade ("ALL" or missing = no filter) minus `exclude_user_ids` minus users already assigned to the course.
    user_ids: list[int] = Field(default_factory=list, max_length=5000)
    location: str | None = Field(None, max_length=120)
    department: str | None = Field(None, max_length=1000)  # one or several, comma-separated
    org: str | None = Field(None, max_length=10)  # Tech or Support
    band: str | None = Field(None, max_length=300)  # names from the bands and grades chart, comma-separated
    grade: str | None = Field(None, max_length=300)
    exclude_user_ids: list[int] = Field(default_factory=list, max_length=50000)


class BatchCreateIn(BatchFieldsIn):
    course_id: int


class BatchesCreateIn(BatchFieldsIn):
    """Several courses at once: one batch for each, all with the same name, dates and learners."""

    course_ids: list[int] = Field(min_length=1, max_length=20)


class BatchCreatedOut(CamelModel):
    batch_id: uuid.UUID
    added_count: int
    skipped_count: int = 0


class CourseBatchOut(BatchCreatedOut):
    course_id: int
    course_name: str


class BatchesCreatedOut(CamelModel):
    batches: list[CourseBatchOut]
    added_count: int
    skipped_count: int
    skipped_courses: list[str]  # nobody left to add: everyone was already assigned, or none of them is eligible


class BatchOut(CamelModel):
    batch_id: uuid.UUID
    course_id: int
    course_name: str
    name: str
    start_date: date
    end_date: date
    due_date: date | None = None
    status: BatchStatus
    rejection_reason: str | None = None
    member_count: int
    completed_count: int


class BatchSummaryOut(CamelModel):
    total_batches: int
    total_scheduled: int
    total_learners: int
    completion_rate: float  # % of the active enrolments that are completed
    # the Approvals tab: only the batches created while approval was required; an approved batch is a scheduled one
    total_approvals: int
    total_pending: int
    total_approved: int
    total_rejected: int


class BatchMemberOut(CamelModel):
    user_id: int
    name: str
    employee_code: str | None = None
    department: str | None = None
    location: str | None = None
    enrollment_status: EnrollmentStatus | None = None


class BatchDetailOut(BatchOut):
    members: list[BatchMemberOut]


class BatchApprovalOut(BatchOut):
    """A batch on the Approvals tab: the batch plus who asked for it and who decided it, and when. `approved_at` /
    `approved_by` are the decision's, so they are also filled for a rejected batch and empty while it is pending."""
    requested_at: UtcDateTime
    requested_by: str | None = None
    approved_at: UtcDateTime | None = None
    approved_by: str | None = None


class CourseApprovalOut(CamelModel):
    """A course on the Approvals page: who asked for it and who decided it. `decided_*` and `rejection_reason` are
    empty while it is pending."""
    course_id: int
    code: str
    name: str
    category: str
    status: CourseApprovalStatus
    rejection_reason: str | None = None
    module_count: int = 0
    question_count: int = 0
    requested_at: UtcDateTime
    requested_by: str | None = None
    decided_at: UtcDateTime | None = None
    decided_by: str | None = None


class RejectIn(CamelModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class EnrollmentRequestIn(CamelModel):
    course_id: int
    note: str | None = Field(default=None, max_length=500)  # why they want the course; the manager reads it


class EnrollmentRequestCreatedOut(CamelModel):
    id: int
    status: RequestStatus


class EnrollmentRequestOut(CamelModel):
    """A request on the Course Requests page."""
    id: int
    user_id: int
    employee_name: str
    employee_code: str | None = None
    department: str | None = None
    designation: str | None = None
    band: str | None = None  # from the designation; None when it is not on the bands and grades chart
    grade: str | None = None
    matches_course: bool | None = None  # None: the course is not aimed at any band or grade
    course_id: int
    course_code: str
    course_name: str
    status: RequestStatus
    note: str | None = None
    rejection_reason: str | None = None
    manager_name: str | None = None
    requested_at: UtcDateTime
    decided_at: UtcDateTime | None = None
    can_approve: bool = False
    can_reject: bool = False


class EnrollmentOut(CamelModel):
    id: int
    user_id: int
    employee_name: str
    employee_code: str | None = None
    course_id: int
    course_name: str
    batch_id: uuid.UUID | None = None
    batch_name: str | None = None
    status: EnrollmentStatus
    progress_pct: int
    is_expired: bool
    can_review: bool = False  # completed, and the batch end date has not passed
    end_date: date | None = None
    due_date: date | None = None
    started_at: UtcDateTime | None = None
    completed_at: UtcDateTime | None = None
    certificate_id: int | None = None
    # True when the course has a pass score (> 0): a failed SCORM quiz then does not block Complete. False (null / 0):
    # the SCORM quiz decides - Complete stays off while the module's scormPassed is false.
    assessment_required: bool = False


class EnrollmentSummaryOut(CamelModel):
    total_enrollments: int
    total_enrolled: int  # not started yet
    total_in_progress: int
    total_completed: int


class MyLearningItem(CamelModel):
    enrollment_id: int
    course_id: int
    course_name: str
    cover_image_url: str | None = None
    category: str | None = None
    batch_name: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    due_date: date | None = None
    assigned_at: UtcDateTime | None = None  # when the learner was enrolled
    completed_at: UtcDateTime | None = None
    status: EnrollmentStatus
    progress_pct: int
    is_expired: bool
    can_review: bool = False  # completed, and the batch end date has not passed
    certificate_id: int | None = None
    certificate_number: str | None = None
    feedback_submitted: bool
    # True when the course has a pass score (> 0): a failed SCORM quiz then does not block Complete. False (null / 0):
    # the SCORM quiz decides - keep Complete off while the module's scormPassed is false.
    assessment_required: bool = False


class MyLearningStats(CamelModel):
    total: int  # every assigned course: not_started + in_progress + completed + expired
    not_started: int
    completed: int
    in_progress: int
    expired: int
    completion_pct: int
    hours_completed: float


class MyLearningOut(CamelModel):
    stats: MyLearningStats
    items: list[MyLearningItem]


class LaunchIn(CamelModel):
    enrollment_id: int
    module_id: int | None = None


class PreviewIn(CamelModel):
    """Authoring preview of a course's SCORM content (LMS Content): no enrolment, nothing is recorded."""
    module_id: int | None = None


class LaunchOut(CamelModel):
    player_url: str
    expires_in: int


class ProgressIn(CamelModel):
    """SCORM 1.2 values posted by the player (camelCase, as in Kanvas)."""
    sco_id: str | None = Field(None, max_length=120)
    package_id: str | None = Field(None, max_length=36)  # optional: only needed to pick one of several SCORM packages
    lesson_location: str | None = Field(None, max_length=255)
    lesson_status: str | None = None
    score_raw: str | float | int | None = None
    score_min: str | float | int | None = None
    score_max: str | float | int | None = None
    total_time: str | None = Field(None, max_length=20)
    suspend_data: str | None = Field(None, max_length=64000)
    local_storage: str | None = Field(None, max_length=256 * 1024)

    @field_validator("lesson_status")
    @classmethod
    def _status(cls, v):
        if v is not None and v not in {m.value for m in LessonStatus}:
            raise ValueError("invalid lessonStatus")
        return v

    @field_validator("score_raw", "score_min", "score_max", mode="before")
    @classmethod
    def _score(cls, v):
        if v is None or v == "":
            return v
        if isinstance(v, bool):
            raise ValueError("invalid score")
        text = str(v).strip()
        try:
            n = float(text)
        except ValueError:
            raise ValueError("score must be a number")
        if not (0 <= n <= 100):
            raise ValueError("score must be between 0 and 100")
        return text


class CourseModuleProgressOut(CamelModel):
    module_id: int
    order: int
    title: str
    type: str
    status: Literal["not_started", "in_progress", "completed"]
    video_position_seconds: int | None = None
    completed_at: UtcDateTime | None = None
    # SCORM modules only: the quiz result recorded by the content
    scorm_score: float | None = None
    scorm_pass_score: float | None = None
    scorm_passed: bool | None = None


class ProgressOut(CamelModel):
    enrollment_id: int
    status: EnrollmentStatus
    progress_pct: int
    lesson_status: str | None = None
    lesson_location: str | None = None
    total_time: str | None = None
    score_raw: str | None = None
    modules: list[dict]  # the SCORM package report (unchanged)
    course_modules: list[CourseModuleProgressOut] = Field(default_factory=list)
    resume_module_id: int | None = None


class ModuleProgressIn(CamelModel):
    """Learner events on one course module: opened (start), video position (save), finished (complete)."""
    action: Literal["start", "save", "complete"]
    video_position_seconds: int | None = Field(None, ge=0, le=10_000_000)

    @model_validator(mode="after")
    def _position_for_save(self):
        if self.action == "save" and self.video_position_seconds is None:
            raise ValueError("videoPositionSeconds is required for action 'save'")
        return self


class ModuleEnrollmentOut(CamelModel):
    status: EnrollmentStatus
    progress_pct: int


class ModuleProgressOut(CamelModel):
    module_id: int
    status: Literal["in_progress", "completed"]
    video_position_seconds: int | None = None
    completed_at: UtcDateTime | None = None
    enrollment: ModuleEnrollmentOut
    next_module_id: int | None = None
    all_modules_completed: bool


class ModuleContentOut(CamelModel):
    id: int
    order: int
    title: str
    type: str
    duration: str | None = None
    content: str = ""
    media_url: str | None = None
    has_scorm: bool = False
    status: Literal["not_started", "in_progress", "completed"]
    video_position_seconds: int | None = None


class QuizQuestionOut(CamelModel):
    id: int
    type: str
    text: str
    options: list[str]
    marks: int
    multiple: bool = False
    # Only filled in the answer preview of a learner who has already passed; never sent while the quiz can still be taken.
    correct_indices: list[int] | None = None
    explanation: str | None = None


class QuizOut(CamelModel):
    enrollment_id: int
    pass_score: int
    # True: the learner has already passed, so `questions` is a read-only preview that includes the correct answers.
    passed: bool = False
    questions: list[QuizQuestionOut]


class QuizSubmitIn(CamelModel):
    answers: dict[str, int | list[int]] = Field(max_length=500)


class CertificateSignerOut(CamelModel):
    title: str
    name: str = ""
    image: str | None = None  # the signature picture's URL (/certificate-templates/<certificate_id>/images/<file>)


class CertificateDetailOut(CamelModel):
    """An issued certificate and its template's design: what the on-screen preview draws."""

    number: str
    learner_name: str
    course_name: str
    score: float | None = None
    issued_at: UtcDateTime
    valid_until: date | None = None
    # the template's picture URL, the company default logo's file name (a course cover), or plain text; None = the
    # built-in Kanvas logo
    logo: str | None = None
    background_image: str | None = None  # the picture's URL
    colors: list[str]
    title_text: str
    intro_text: str
    show_pass_score: bool
    signers: list[CertificateSignerOut]
    layout: Literal["classic", "modern", "elegant", "corporate", "minimal", "sidebar"] = "classic"  # the template's design
    tenant_logo_url: str | None = None  # top-right as on the PDF: the template's own tenant logo; for the default certificate, the tenant's brand logo; else None


class QuizResultOut(CamelModel):
    score_pct: float
    scored_marks: int = 0
    total_marks: int = 0
    pass_score: int = 0
    passed: bool
    certificate_id: int | None = None


class FeedbackIn(CamelModel):
    ratings: dict[str, int]
    overall_rating: OverallRating | int
    improvement_text: str | None = Field(None, max_length=2000)


class FeedbackCreatedOut(CamelModel):
    id: int
