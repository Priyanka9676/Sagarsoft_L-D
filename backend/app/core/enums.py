"""One StrEnum per varchar column that carries a fixed vocabulary (schema section 3b). Stored as plain varchar."""
from enum import StrEnum

from sqlalchemy import Enum


class BatchStatus(StrEnum):
    PENDING_APPROVAL = "pending_approval"
    SCHEDULED = "scheduled"
    REJECTED = "rejected"


class CourseApprovalStatus(StrEnum):
    """Whether a course may be published. A course made by someone without `course.approve` starts as `draft` and is
    `pending` once its author sends it for approval."""
    DRAFT = "draft"
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class RequestStatus(StrEnum):
    """An employee's request to be enrolled. The first two are open: the employee cannot ask for the course again."""
    WAITING_MANAGER = "waiting_manager"
    WAITING_BATCH = "waiting_batch"  # approved, waiting for an admin to put the employee in a batch
    SCHEDULED = "scheduled"  # in a batch
    REJECTED = "rejected"
    CANCELLED = "cancelled"


class EnrollmentStatus(StrEnum):
    ENROLLED = "enrolled"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class LessonStatus(StrEnum):
    NOT_ATTEMPTED = "not attempted"
    BROWSED = "browsed"
    INCOMPLETE = "incomplete"
    FAILED = "failed"
    COMPLETED = "completed"
    PASSED = "passed"


class ModuleProgressStatus(StrEnum):
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"


class OverallRating(StrEnum):
    EXCELLENT = "excellent"
    GOOD = "good"
    AVERAGE = "average"
    POOR = "poor"
    VERY_POOR = "very_poor"


class NotificationStatus(StrEnum):
    """Delivery status of one notification_log row (one recipient, one channel)."""
    PENDING = "pending"  # e-mail queued, not handed to the mail server yet
    SENT = "sent"  # e-mail accepted by the mail server / in-app notification delivered to the inbox
    FAILED = "failed"
    SKIPPED_NO_RECIPIENT = "skipped_no_recipient"  # the recipient has no e-mail address
    SKIPPED_NOT_CONFIGURED = "skipped_not_configured"  # no mail server configured (KANVAS_LMS_SMTP_HOST)


class NotificationChannel(StrEnum):
    EMAIL = "email"
    IN_APP = "in_app"


class NotificationEvent(StrEnum):
    """The notification types. The value is also the template key (lms.notification_templates.template_key)."""
    COURSE_ENROLLED = "course_enrolled"
    CLASS_UPCOMING = "class_upcoming"
    ASSESSMENT_DEADLINE = "assessment_deadline"
    ASSIGNMENT_SUBMITTED = "assignment_submitted"
    COURSE_ANNOUNCEMENT = "course_announcement"
    COURSE_UPDATED = "course_updated"
    CERTIFICATE_ISSUED = "certificate_issued"
    TRAINING_REMINDER = "training_reminder"
    CALENDAR_EVENT_SCHEDULED = "calendar_event_scheduled"
    CALENDAR_EVENT_RESCHEDULED = "calendar_event_rescheduled"
    CALENDAR_EVENT_UPDATED = "calendar_event_updated"
    CALENDAR_EVENT_CANCELLED = "calendar_event_cancelled"


class CalendarEventType(StrEnum):
    """What a calendar event is. The first four are created by instructors / administrators (lms.calendar_events);
    COURSE_DEADLINE is never stored: it is read from each batch's due date (else its end date)."""
    TRAINING_SESSION = "training_session"
    LIVE_CLASS = "live_class"
    EXAMINATION = "examination"
    ASSIGNMENT_DEADLINE = "assignment_deadline"
    COURSE_DEADLINE = "course_deadline"


# the stored types that are a moment (a due time), not a span
DEADLINE_EVENT_TYPES = frozenset({CalendarEventType.ASSIGNMENT_DEADLINE})
STORED_EVENT_TYPES = tuple(t for t in CalendarEventType if t != CalendarEventType.COURSE_DEADLINE)


class CalendarEventStatus(StrEnum):
    SCHEDULED = "scheduled"
    CANCELLED = "cancelled"


class RecipientGroup(StrEnum):
    """Who receives a notification type, besides (or instead of) the learner it is about."""
    LEARNER = "learner"
    REPORTING_MANAGER = "reporting_manager"
    ADMIN = "admin"
    HR = "hr"


class HrPolicyStatus(StrEnum):
    DRAFT = "draft"
    PENDING_REVIEW = "pending_review"
    APPROVED = "approved"
    PUBLISHED = "published"
    ARCHIVED = "archived"


class HrPolicyAction(StrEnum):
    CREATED = "created"
    SUBMITTED = "submitted"
    APPROVED = "approved"
    REJECTED = "rejected"
    PUBLISHED = "published"
    ARCHIVED = "archived"
    SOFT_DELETED = "soft_deleted"
    RESTORED = "restored"
    REMINDER_SENT = "reminder_sent"  # allowed by the table's check constraint; nothing writes it yet


class AuditOutcome(StrEnum):
    SUCCESS = "success"
    FAILURE = "failure"
    DENIED = "denied"


class Gender(StrEnum):
    MALE = "male"
    FEMALE = "female"
    OTHER = "other"


class RoleCode(StrEnum):
    """The six roles that may sign in (rows live in lms.roles). The order here is the order they are listed in
    (the Roles & Privileges columns, the role dropdowns): `ROLE_ORDER`."""
    SUPER_ADMIN = "super_admin"
    ADMIN = "admin"
    L_AND_D = "l_and_d"  # Learning & Development
    MANAGER = "manager"
    HR = "hr"
    EMPLOYEE = "employee"


ROLE_ORDER = {code.value: rank for rank, code in enumerate(RoleCode)}


def enum_column(enum_cls: type[StrEnum], length: int) -> Enum:
    return Enum(
        enum_cls,
        native_enum=False,
        create_constraint=False,
        validate_strings=True,
        values_callable=lambda e: [m.value for m in e],
        length=length,
    )
