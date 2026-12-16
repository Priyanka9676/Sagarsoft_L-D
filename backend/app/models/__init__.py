"""Every SQLAlchemy model, one module per area (the notification tables are in app/notifications/models.py). Import models from here: `from app.models import Course, LmsUser`.

Importing this package registers every table on `Base.metadata`; `python -m app.setup_db` creates them. Every table lives in
KANVAS_DB_SCHEMA and extends `AuditedBase` (core/database.py): is_active, created_at, modified_at, created_by, modified_by.
"""
from ..notifications.models import EmailSettings, NotificationLog, NotificationTemplate, UserNotification
from .announcements import CourseAnnouncement
from .branding import Brand
from .calendar import CalendarEvent
from .certificates import CertificateTemplate
from .courses import Band, JobTitle, Course, Grade, CourseCategory, CourseModule, QuizQuestion, ScormPackage
from .hr_policy import HrPolicy, HrPolicyAcknowledgement, HrPolicyVersion, HrPolicyWorkflowHistory
from .identity import Department, LmsUser, Privilege, RefreshToken, Role, RolePrivilege, Setting
from .learning import Batch, CourseFeedback, Enrollment, EnrollmentRequest, LmsCertificate, LmsScormProgress, ModuleProgress, QuizAttempt
from .support import LmsAuditLog

__all__ = [
    # courses, certificates, branding
    "Band", "JobTitle", "Brand", "CertificateTemplate", "Grade", "Course", "CourseCategory", "CourseModule", "QuizQuestion", "ScormPackage",
    # users, roles, settings
    "Department", "LmsUser", "Privilege", "RefreshToken", "Role", "RolePrivilege", "Setting",
    # learning
    "Batch", "CourseFeedback", "Enrollment", "EnrollmentRequest", "LmsCertificate", "LmsScormProgress", "ModuleProgress", "QuizAttempt",
    # calendar, policies, notifications, audit
    "CalendarEvent", "HrPolicy", "HrPolicyAcknowledgement", "HrPolicyVersion", "HrPolicyWorkflowHistory",
    "CourseAnnouncement", "NotificationLog", "NotificationTemplate", "UserNotification",
    "LmsAuditLog",
    "EmailSettings",
]
