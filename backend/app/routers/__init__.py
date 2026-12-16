"""Assembles every LMS route under the `/lms` prefix. Importing this module validates the LMS settings, so the
application refuses to start without a proper KANVAS_LMS_JWT_SECRET.

Layering: routers (HTTP in/out only) -> services (business rules, commit) -> repositories (queries)."""

from fastapi import APIRouter

from ..core.config import get_settings
from ..notifications.routers import admin as notification_admin, inbox as notification_inbox
from . import (  # noqa: E402
    administration, announcements, audit_log, auth, authoring, batch_approvals, batches, calendar, categories,
    certificate_templates, content, course_approvals, course_masters, courses, departments, employee_history, enrollment_requests, enrollments, health, hr_policy, learning,
    job_titles, reports, roles, settings, users,
)

_settings = get_settings()
_settings.validate_lms()  # raises at start-up when KANVAS_LMS_JWT_SECRET is missing/default/weak

router = APIRouter(prefix="/lms")
for _module in (
    health, auth, users, roles, settings, certificate_templates, courses, batches, batch_approvals,
    enrollments, enrollment_requests, learning, content, authoring, course_approvals, employee_history, reports, notification_inbox, notification_admin, announcements,
    calendar, hr_policy, categories, course_masters, departments, job_titles, audit_log, administration,
):
    router.include_router(_module.router)
router.include_router(employee_history.self_router)  # /my/training-history: the employee's own record
