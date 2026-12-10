"""Every SQLAlchemy model, one module per area. Import models from here: `from app.models import Course, LmsUser`.

Importing this package registers every table on `Base.metadata`; `python -m app.setup_db` creates them. Every table lives in
KANVAS_DB_SCHEMA and extends `AuditedBase` (core/database.py): is_active, created_at, modified_at, created_by, modified_by.
"""
from .branding import Brand
from .calendar import CalendarEvent
from .certificates import CertificateTemplate
from .courses import Course, CourseCategory, CourseModule, QuizQuestion, ScormPackage
from .hr_policy import HrPolicy, HrPolicyAcknowledgement, HrPolicyVersion, HrPolicyWorkflowHistory
from .identity import LmsUser, Privilege, RefreshToken, Role, RolePrivilege, Setting
from .learning import Batch, CourseFeedback, Enrollment, LmsCertificate, LmsScormProgress, ModuleProgress, QuizAttempt
from .notifications import CourseAnnouncement, NotificationLog, NotificationTemplate, UserNotification
from .support import LmsAuditLog

__all__ = [
    # courses, certificates, branding
    "Brand", "CertificateTemplate", "Course", "CourseCategory", "CourseModule", "QuizQuestion", "ScormPackage",
    # users, roles, settings
    "LmsUser", "Privilege", "RefreshToken", "Role", "RolePrivilege", "Setting",
    # learning
    "Batch", "CourseFeedback", "Enrollment", "LmsCertificate", "LmsScormProgress", "ModuleProgress", "QuizAttempt",
    # calendar, policies, notifications, audit
    "CalendarEvent", "HrPolicy", "HrPolicyAcknowledgement", "HrPolicyVersion", "HrPolicyWorkflowHistory",
    "CourseAnnouncement", "NotificationLog", "NotificationTemplate", "UserNotification",
    "LmsAuditLog",
]
