COURSE_LEVELS = ["Foundation", "Intermediate", "Advanced"]
# How a course is delivered (courses.delivery_mode); schemas.DeliveryMode lists the same values.
DELIVERY_MODES = ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"]

# What a new database starts with (setup_db); afterwards the tables course_categories and departments are the lists.
DEFAULT_CATEGORIES = ("Technical", "Support", "Management")
DEFAULT_DEPARTMENTS = (
    "IT", "Finance & Accounts", "Admin & Facilities", "System Administration", "Human Resources", "Talent Acquisition",
    "PMO", "Vendor Management", "RPO", "US Accounts",
)

# The time zone dates are shown in (exports, reports, notifications); set once at startup in main.py.
DISPLAY_TIMEZONE = "Asia/Kolkata"

# Shown to a learner who finishes a course whose own completion message was left blank. The database column
# carries the same text as its DEFAULT (see courses.completion_message) - keep the two in sync.
DEFAULT_COMPLETION_MESSAGE = "Great job! You have completed this course."

# How many months a certificate stays valid unless a course (or the settings) says otherwise. The course form starts
# from the same number (CERT_MONTHS_DEFAULT in courseValidation.ts).
DEFAULT_CERT_VALID_MONTHS = 3

# ---- the organisation (this installation serves one): its name until a brand sets another, and the prefix of certificate numbers
ORGANIZATION_NAME = "Sagarsoft"
ORGANIZATION_CODE = "SAGARSOFT"

# ---- request handling, roles and advisory locks
NO_STORE = {"Cache-Control": "no-store"}
ADMIN = "admin"  # role code of the administrator
SUPER_ADMIN = "super_admin"  # role code of the Super Admin: holds every privilege by default
REPORTING_ROLES = (ADMIN, "hr", "manager")  # roles a user may report to ("Reporting to" dropdown, manager_user_id)

# pg advisory lock ids: serialise read-check-write sequences
LOCK_USERS = 1001  # last-admin and duplicate checks
LOCK_ROLES = 1002  # role privilege overrides
LOCK_BATCHES = 1003  # batch creation: the "already assigned" check + insert
LOCK_COURSES = 1004  # course authoring: the duplicate-name check + insert/rename
LOCK_HR_POLICY = 1005  # policies: the duplicate number / name check + create, rename or restore
