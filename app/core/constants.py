CATEGORY_TYPES = ["Organization-wide", "Function-based", "Role-based", "Industry and sector"]
COURSE_LEVELS = ["Foundation", "Intermediate", "Advanced"]
# How a course is delivered (courses.delivery_mode); schemas.DeliveryMode lists the same values.
DELIVERY_MODES = ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"]

# (type, code, name) - the capability-framework taxonomy a course's category belongs to. `code` is the
# stable short id shown next to the name (e.g. "A1", "C2") in the category browser.
CAPABILITY_CATEGORIES: list[tuple[str, str, str]] = [
    ("Organization-wide", "A1", "Mandatory, Statutory and Compliance"),
    ("Organization-wide", "A2", "Information Security, Data Privacy and Digital Risk"),
    ("Organization-wide", "A3", "Health, Safety and Wellbeing"),
    ("Organization-wide", "A4", "Culture, Inclusion and Ways of Working"),
    ("Organization-wide", "A5", "Artificial Intelligence Literacy and Enablement"),
    ("Organization-wide", "A6", "Foundational Workplace Capability"),
    ("Function-based", "B1", "Human Resources"),
    ("Function-based", "B2", "Finance and Accounting"),
    ("Function-based", "B3", "Sales and Business Development"),
    ("Function-based", "B4", "Marketing and Brand"),
    ("Function-based", "B5", "Information Technology and Engineering"),
    ("Function-based", "B6", "Operations and Service Delivery"),
    ("Function-based", "B7", "Supply Chain, Procurement and Logistics"),
    ("Function-based", "B8", "Legal, Risk and Compliance"),
    ("Function-based", "B9", "Customer Success and Support"),
    ("Function-based", "B10", "Product Management and Design"),
    ("Function-based", "B14", "Data, Analytics and Artificial Intelligence"),
    ("Role-based", "C2", "Managers: Leading People, Teams and Sub Functions"),
    ("Role-based", "C3", "Directors and Executives: Leading Organizations, Departments, Units and Profit Centers"),
    ("Industry and sector", "D1", "Technology and Software"),
    ("Industry and sector", "D2", "Manufacturing Operations & Industrial Excellence"),
    ("Industry and sector", "D4", "Retail"),
    ("Industry and sector", "D5", "Consumer Products"),
    ("Industry and sector", "D6", "Mastering BFSI (India Context): Frameworks, Regulation, and Compliance"),
]

# The time zone dates are shown in (exports, reports, notifications); set once at startup in main.py.
DISPLAY_TIMEZONE = "Asia/Kolkata"

# Shown to a learner who finishes a course whose own completion message was left blank. The database column
# carries the same text as its DEFAULT (see courses.completion_message) - keep the two in sync.
DEFAULT_COMPLETION_MESSAGE = "Great job! You have completed this course."

# How many months a certificate stays valid unless a course (or, in the tenant LMS, the tenant's settings) says
# otherwise. Both apps' course forms start from the same number (CERT_MONTHS_DEFAULT in their courseValidation.ts).
DEFAULT_CERT_VALID_MONTHS = 3

# ---- request handling, roles and advisory locks
NO_STORE = {"Cache-Control": "no-store"}
ADMIN = "admin"  # role code of the tenant administrator
POLICY_MODULE = "policies"  # the privileges of General Policy Documents (only while the tenant has the module on)
SUPER_ADMIN = "super_admin"  # role code of the Super Admin: holds every privilege by default
REPORTING_ROLES = (ADMIN, "hr", "manager")  # roles a user may report to ("Reporting to" dropdown, manager_user_id)

# pg advisory lock classes (paired with the tenant id): serialise read-check-write sequences per tenant
LOCK_USERS = 1001  # user limit + last-admin checks
LOCK_ROLES = 1002  # role privilege overrides
LOCK_BATCHES = 1003  # batch creation: the "already assigned" check + insert
LOCK_COURSES = 1004  # course authoring: the duplicate-name check + insert/rename
LOCK_HR_POLICY = 1005  # policies: the duplicate number / name check + create, rename or restore
