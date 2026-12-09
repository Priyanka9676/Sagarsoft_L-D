"""Every SQLAlchemy model, one module per area. Import models from here: `from app.models import Course, LmsUser`.

Importing this package registers every table on `Base.metadata`; `python -m app.setup_db` creates them. The course,
certificate-template and tenant tables live in KANVAS_DB_SCHEMA, the others in KANVAS_LMS_SCHEMA (core/database.py).
"""
from .calendar import CalendarEvent
from .certificates import CertificateTemplate
from .courses import Course, CourseCategory, CourseModule, QuizQuestion, ScormPackage
from .hr_policy import HrPolicy, HrPolicyAcknowledgement, HrPolicyVersion, HrPolicyWorkflowHistory
from .identity import LmsUser, Privilege, RefreshToken, Role, RolePrivilege, TenantSetting
from .learning import Batch, CourseFeedback, Enrollment, LmsCertificate, LmsScormProgress, ModuleProgress, QuizAttempt
from .notifications import CourseAnnouncement, NotificationLog, NotificationTemplate, UserNotification
from .support import LmsAuditLog
from .tenant import Brand, Tenant, TenantCourse

__all__ = [
    # courses, certificates, tenant
    "Brand", "CertificateTemplate", "Course", "CourseCategory", "CourseModule", "QuizQuestion", "ScormPackage", "Tenant",
    "TenantCourse",
    # users and roles
    "LmsUser", "Privilege", "RefreshToken", "Role", "RolePrivilege", "TenantSetting",
    # learning
    "Batch", "CourseFeedback", "Enrollment", "LmsCertificate", "LmsScormProgress", "ModuleProgress", "QuizAttempt",
    # calendar, policies, notifications, audit
    "CalendarEvent", "HrPolicy", "HrPolicyAcknowledgement", "HrPolicyVersion", "HrPolicyWorkflowHistory",
    "CourseAnnouncement", "NotificationLog", "NotificationTemplate", "UserNotification",
    "LmsAuditLog",
]
