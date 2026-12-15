"""Course authoring input: courses, their modules and quiz questions. The rules mirror the frontend's
utils/courseValidation.ts."""
import re
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints, field_validator, model_validator

from ..core.constants import DEFAULT_CERT_VALID_MONTHS, DEFAULT_COMPLETION_MESSAGE
from .common import ActiveState, CamelModel

CourseLevel = Literal["Foundation", "Intermediate", "Advanced"]
DeliveryMode = Literal["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"]  # constants.DELIVERY_MODES

# -------------------------------------------------------------------- course categories
# The name of an active course category (services/authoring.py checks it against the course_categories table).
CategoryRef = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


# ---- course field rules (the frontend's utils/courseValidation.ts mirrors these)
_TITLE_RE = re.compile(r"^[\w &'’()\[\],.:;!?\-/+#@%]+$", re.UNICODE)
_CODE_RE = re.compile(r"^[A-Z0-9]+(?:[-_][A-Z0-9]+)*$")
_QUIZ_COUNT_RE = re.compile(r"^(?:all|[1-9]\d{0,3})$", re.IGNORECASE)
_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u2028\u2029]")


def _clean_title(value: str) -> str:
    value = re.sub(r"\s+", " ", value.strip())
    if len(value) < 3:
        raise ValueError("Course title must be at least 3 characters")
    if not re.search(r"[^\W_]", value):
        raise ValueError("Course title must contain letters or numbers")
    if not _TITLE_RE.match(value):
        raise ValueError("Course title contains characters that are not allowed")
    return value


def _clean_code(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None  # blank = auto-generated
    value = value.strip().upper()
    if not _CODE_RE.match(value):
        raise ValueError("Course code may only use capital letters, numbers, hyphens and underscores, starting and ending with a letter or number")
    return value


def _clean_long_text(value: str | None, *, label: str) -> str | None:
    """Optional free text with no length limits; only control characters are rejected."""
    if value is None:
        return None
    value = value.strip()
    if not value:
        return ""
    if _CONTROL_RE.search(value):
        raise ValueError(f"{label} contains characters that are not allowed")
    return value


def _clean_outcomes(items: list[str] | None) -> list[str] | None:
    if items is None:
        return None
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in items:
        value = raw.strip()
        if not value:
            continue
        if not 3 <= len(value) <= 200:
            raise ValueError("Each learning outcome must be 3 to 200 characters")
        if _CONTROL_RE.search(value):
            raise ValueError("A learning outcome contains characters that are not allowed")
        key = re.sub(r"\s+", " ", value.lower())
        if key in seen:
            raise ValueError("Learning outcomes must be different from each other")
        seen.add(key)
        cleaned.append(value)
    return cleaned


# ---- course catalog fields (instructor, language, keywords, bands, grades); courseValidation.ts mirrors these
INSTRUCTOR_MAX = 150
LANGUAGE_MAX = 40
KEYWORD_MAX, KEYWORDS_MAX = 40, 20
TAG_MAX, TAGS_MAX = 30, 20  # one band / grade, and how many a course may list
# Letters, numbers, spaces and a little punctuation. No comma: the catalog's filters send several values comma-separated.
_TAG_RE = re.compile(r"^[\w .&'’()/+#-]+$", re.UNICODE)


def _clean_name_text(value: str | None, *, label: str, max_len: int) -> str | None:
    """An optional one-line text (instructor, language): spaces collapsed; blank = None (cleared on an update)."""
    if value is None:
        return None
    value = re.sub(r"\s+", " ", value.strip())
    if not value:
        return None
    if len(value) > max_len:
        raise ValueError(f"{label} must be {max_len} characters or fewer")
    if not re.search(r"[^\W_]", value) or not _TAG_RE.match(value):
        raise ValueError(f"{label} may only use letters, numbers, spaces and . & ' ( ) / + # -")
    return value


def _clean_tags(items: list[str] | None, *, label: str, max_len: int, max_items: int) -> list[str] | None:
    """Keywords, bands, grades: blanks dropped, spaces collapsed, duplicates (ignoring case) dropped keeping the first."""
    if items is None:
        return None
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in items:
        value = re.sub(r"\s+", " ", (raw or "").strip())
        if not value or value.lower() in seen:
            continue
        if len(value) > max_len:
            raise ValueError(f"Each {label} must be {max_len} characters or fewer")
        if not re.search(r"[^\W_]", value) or not _TAG_RE.match(value):
            raise ValueError(f"A {label} may only use letters, numbers, spaces and . & ' ( ) / + # - (no commas)")
        seen.add(value.lower())
        cleaned.append(value)
    if len(cleaned) > max_items:
        raise ValueError(f"At most {max_items} {label}s are allowed")
    return cleaned


def clean_master_name(value: str) -> str:
    """A grade or band name of the master lists: the same rule as the ones a course lists."""
    cleaned = _clean_tags([value], label="name", max_len=TAG_MAX, max_items=1)
    if not cleaned:
        raise ValueError("Must not be blank")
    return cleaned[0]


def _clean_quiz_count(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    value = value.strip()
    if not _QUIZ_COUNT_RE.match(value):
        raise ValueError('Quiz question count must be a whole number of 1 or more, or "all"')
    return value.lower()


Org = Literal["Tech", "Support"]
ChartCell = Annotated[str, StringConstraints(pattern=r"^\d{1,9}:\d{1,9}$")]  # "<band id>:<grade id>"


class _CourseRules:
    """Shared field checks for creating and updating a course."""

    @field_validator("name", check_fields=False)
    @classmethod
    def _v_name(cls, v):
        return None if v is None else _clean_title(v)

    @field_validator("code", check_fields=False)
    @classmethod
    def _v_code(cls, v):
        return _clean_code(v)

    @field_validator("description", check_fields=False)
    @classmethod
    def _v_description(cls, v):
        return _clean_long_text(v, label="Description")

    @field_validator("completion_message", check_fields=False)
    @classmethod
    def _v_message(cls, v):
        # Left blank -> the platform's default message (an untouched field on an update stays None = unchanged).
        v = _clean_long_text(v, label="Completion message")
        return DEFAULT_COMPLETION_MESSAGE if v == "" else v

    @field_validator("learning_outcomes", check_fields=False)
    @classmethod
    def _v_outcomes(cls, v):
        return _clean_outcomes(v)

    @field_validator("quiz_question_count", check_fields=False)
    @classmethod
    def _v_quiz(cls, v):
        return _clean_quiz_count(v)

    @field_validator("instructor_name", check_fields=False)
    @classmethod
    def _v_instructor(cls, v):
        return _clean_name_text(v, label="Instructor name", max_len=INSTRUCTOR_MAX)

    @field_validator("language", check_fields=False)
    @classmethod
    def _v_language(cls, v):
        return _clean_name_text(v, label="Language", max_len=LANGUAGE_MAX)

    @field_validator("keywords", check_fields=False)
    @classmethod
    def _v_keywords(cls, v):
        return _clean_tags(v, label="keyword", max_len=KEYWORD_MAX, max_items=KEYWORDS_MAX)

class CourseIn(_CourseRules, CamelModel):
    name: str = Field(min_length=1, max_length=150)
    category: CategoryRef
    level: CourseLevel | None = None
    description: str = ""
    price: int = Field(default=0, ge=0)
    type: Literal["Free", "Paid"] = "Free"
    status: ActiveState = "Active"
    lms_course_id: str | None = Field(default=None, max_length=40)  # blank = auto-generated
    scorm_package: str | None = None  # id returned by POST /scorm/upload
    code: str | None = Field(default=None, max_length=20)  # blank = auto-generated ("C001", ...)
    cover_image: str | None = None  # id returned by POST /courses/upload-cover
    pass_score: int = Field(default=70, ge=0, le=100)
    duration_hours: float | None = Field(default=None, gt=0, le=1000)
    quiz_question_count: str | None = Field(default=None, max_length=20)
    cert_valid_months: int | None = Field(default=DEFAULT_CERT_VALID_MONTHS, ge=1, le=120)
    # The template, by its certificate_id. When it is left out the course gets the default template.
    certificate_id: UUID | None = None
    completion_message: str = DEFAULT_COMPLETION_MESSAGE
    learning_outcomes: list[str] = Field(default_factory=list, max_length=20)  # at most 20 bullets
    # Course catalog details (see models.Course). Lists are checked by _CourseRules; the max_length is only a cap on raw input.
    instructor_name: str | None = None
    keywords: list[str] = Field(default_factory=list, max_length=100)
    audience_org: Org | None = None  # None: both organisations
    audience_cells: list[ChartCell] = Field(default_factory=list, max_length=200)  # empty: every band and grade
    delivery_mode: DeliveryMode | None = None
    language: str | None = None
    enrollment_open: bool = True


class CourseUpdate(_CourseRules, CamelModel):
    # Why it is being deactivated; written to the audit log, not stored on the course.
    reason: str | None = Field(default=None, max_length=300)
    name: str | None = Field(default=None, min_length=1, max_length=150)
    category: CategoryRef | None = None
    level: CourseLevel | None = None
    description: str | None = None
    price: int | None = Field(default=None, ge=0)
    type: Literal["Free", "Paid"] | None = None
    status: ActiveState | None = None
    lms_course_id: str | None = Field(default=None, min_length=1, max_length=40)
    scorm_package: str | None = None  # attach/replace with the id returned by POST /scorm/upload
    remove_scorm: bool = False
    cover_image: str | None = None
    pass_score: int | None = Field(default=None, ge=0, le=100)
    duration_hours: float | None = Field(default=None, gt=0, le=1000)
    quiz_question_count: str | None = Field(default=None, max_length=20)
    cert_valid_months: int | None = Field(default=None, ge=1, le=120)
    certificate_id: UUID | None = None
    completion_message: str | None = None
    learning_outcomes: list[str] | None = Field(default=None, max_length=20)
    # null (or a blank text) clears instructor, delivery mode and language; [] clears a list
    instructor_name: str | None = None
    keywords: list[str] | None = Field(default=None, max_length=100)
    audience_org: Org | None = None
    audience_cells: list[ChartCell] | None = Field(default=None, max_length=200)
    delivery_mode: DeliveryMode | None = None
    language: str | None = None
    enrollment_open: bool | None = None


# ---------------------------------------------------------------- course modules
ModuleType = Literal["text", "image", "video", "document", "hybrid", "scorm"]


_MODULE_DURATION_RE = re.compile(r"^(\d{1,4})(?:\s*(?:min|mins|minutes))?$", re.IGNORECASE)


def _clean_module_title(value: str) -> str:
    value = re.sub(r"\s+", " ", value.strip())
    if len(value) < 3:
        raise ValueError("Module title must be at least 3 characters")
    if not re.search(r"[^\W_]", value):
        raise ValueError("Module title must contain letters or numbers")
    if not _TITLE_RE.match(value):
        raise ValueError("Module title contains characters that are not allowed")
    return value


def _clean_module_duration(value: str | None) -> str | None:
    """Minutes, 1-1440. Older records stored things like "15 min": those are accepted and saved as plain digits."""
    if value is None or not value.strip():
        return None
    m = _MODULE_DURATION_RE.match(value.strip())
    if not m or not 1 <= int(m.group(1)) <= 1440:
        raise ValueError("Duration must be a whole number of minutes between 1 and 1440")
    return str(int(m.group(1)))


class _ModuleRules:
    @field_validator("title", check_fields=False)
    @classmethod
    def _v_title(cls, v):
        return None if v is None else _clean_module_title(v)

    @field_validator("duration", check_fields=False)
    @classmethod
    def _v_duration(cls, v):
        return _clean_module_duration(v)


class CourseModuleUpdate(_ModuleRules, CamelModel):
    course_id: int | None = None
    order: int | None = Field(default=None, ge=1, le=9999)
    title: str | None = Field(default=None, min_length=1, max_length=200)
    type: ModuleType | None = None
    duration: str | None = Field(default=None, max_length=40)
    status: ActiveState | None = None
    content: str | None = Field(default=None, max_length=200_000)
    media: str | None = Field(default=None, max_length=80)
    scorm_package: str | None = None  # attach/replace with the id returned by POST /scorm/upload
    remove_scorm: bool = False


# ---------------------------------------------------------------- quiz questions
QuizQuestionType = Literal["single choice", "true false", "multi choice"]


def _clean_options(values: list[str] | None) -> list[str] | None:
    """Options are trimmed, none may be blank or longer than 300 characters, and no two may be the same."""
    if values is None:
        return None
    cleaned = [v.strip() for v in values]
    if any(not v for v in cleaned):
        raise ValueError("options cannot be blank")
    if any(len(v) > 300 for v in cleaned):
        raise ValueError("each option must be 300 characters or fewer")
    if len({v.lower() for v in cleaned}) != len(cleaned):
        raise ValueError("options must all be different")
    return cleaned


class QuizQuestionIn(CamelModel):
    course_id: int
    module_id: int | None = None  # None = certification quiz
    type: QuizQuestionType = "single choice"
    category: str = Field(default="Final Assessment", max_length=80)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)]
    options: list[str] = Field(min_length=2, max_length=6)
    correct_index: int = Field(default=0, ge=0)
    correct_indices: list[int] | None = None
    marks: int = Field(default=1, ge=1, le=100)
    explanation: str = Field(default="", max_length=1000)

    @field_validator("options")
    @classmethod
    def _options(cls, v: list[str]) -> list[str]:
        return _clean_options(v)

    @model_validator(mode="after")
    def _check_correct_index(self) -> "QuizQuestionIn":
        # A true/false question is just a 2-option single-choice one under the hood - force the options so
        # the stored data is always consistent, whatever the client happened to send for them.
        if self.type == "true false":
            self.options = ["True", "False"]
        if self.type == "multi choice":
            picked = sorted(set(self.correct_indices or []))
            if len(picked) < 2:
                raise ValueError("a multi choice question needs at least two correct answers")
            if picked[-1] >= len(self.options):
                raise ValueError(f"correctIndices must be within options (0-{len(self.options) - 1})")
            self.correct_indices = picked
            self.correct_index = picked[0]
        else:
            self.correct_indices = None
        if self.correct_index >= len(self.options):
            raise ValueError(f"correctIndex must be within options (0-{len(self.options) - 1})")
        return self


class QuizQuestionUpdate(CamelModel):
    course_id: int | None = None
    module_id: int | None = None  # send null to move a question to the certification quiz
    type: QuizQuestionType | None = None
    category: str | None = Field(default=None, max_length=80)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)] | None = None
    options: list[str] | None = Field(default=None, min_length=2, max_length=6)
    correct_index: int | None = Field(default=None, ge=0)
    correct_indices: list[int] | None = None
    marks: int | None = Field(default=None, ge=1, le=100)
    explanation: str | None = Field(default=None, max_length=1000)

    @field_validator("options")
    @classmethod
    def _options(cls, v: list[str] | None) -> list[str] | None:
        return _clean_options(v)

    @model_validator(mode="after")
    def _check_correct_index(self) -> "QuizQuestionUpdate":
        if self.options is not None and self.correct_index is not None and self.correct_index >= len(self.options):
            raise ValueError(f"correctIndex must be within options (0-{len(self.options) - 1})")
        return self
