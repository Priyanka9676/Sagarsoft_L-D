COURSE_LEVELS = ["Foundation", "Intermediate", "Advanced"]
# How a course is delivered (courses.delivery_mode); schemas.DeliveryMode lists the same values.
DELIVERY_MODES = ["Self-paced", "Instructor-led", "Virtual instructor-led", "Blended"]

# What a new database starts with (setup_db); afterwards the tables course_categories and departments are the lists.
DEFAULT_CATEGORIES = ("Technical", "Support", "Management")
DEFAULT_DEPARTMENTS = (
    "IT", "Finance & Accounts", "Admin & Facilities", "System Administration", "Human Resources", "Talent Acquisition",
    "PMO", "Vendor Management", "RPO", "US Accounts",
)

# The bands and grades chart. Every job title (a user's designation) sits in one band and grade of one organisation.
DEFAULT_BANDS = ("M", "B & A", "Doer Lead", "Doer", "Trainee")
DEFAULT_GRADES = ("G1", "G2", "G3", "G4")
# (title, organisation, band, grade)
DEFAULT_JOB_TITLES = (
    ("Assistant Vice President", "Tech", "M", "G1"),
    ("Vice President (Tech)", "Tech", "M", "G2"),
    ("Senior Vice President (Tech)", "Tech", "M", "G3"),
    ("Executive Vice President", "Tech", "M", "G4"),
    ("Manager (Tech)", "Tech", "B & A", "G1"),
    ("Senior Architect", "Tech", "B & A", "G1"),
    ("Senior Manager (Tech)", "Tech", "B & A", "G2"),
    ("Principal Architect", "Tech", "B & A", "G2"),
    ("Group Manager", "Tech", "B & A", "G3"),
    ("Principal Engineer", "Tech", "Doer Lead", "G1"),
    ("Lead Engineer", "Tech", "Doer Lead", "G2"),
    ("Senior Lead", "Tech", "Doer Lead", "G3"),
    ("Associate Manager", "Tech", "Doer Lead", "G4"),
    ("Architect", "Tech", "Doer Lead", "G4"),
    ("Associate Engineer", "Tech", "Doer", "G1"),
    ("Engineer", "Tech", "Doer", "G2"),
    ("Senior Engineer", "Tech", "Doer", "G3"),
    ("Trainee Engineer", "Tech", "Trainee", "G1"),
    ("Head", "Support", "M", "G1"),
    ("Vice President (Support)", "Support", "M", "G2"),
    ("Senior Vice President (Support)", "Support", "M", "G3"),
    ("Manager (Support)", "Support", "B & A", "G1"),
    ("Senior Manager (Support)", "Support", "B & A", "G2"),
    ("Lead", "Support", "Doer Lead", "G1"),
    ("Assistant Manager", "Support", "Doer Lead", "G2"),
    ("Deputy Manager", "Support", "Doer Lead", "G3"),
    ("Associate", "Support", "Doer", "G1"),
    ("Executive", "Support", "Doer", "G2"),
    ("Senior Executive", "Support", "Doer", "G3"),
    ("Trainee", "Support", "Trainee", "G1"),
)

# Choices of the bulk upload's "Emp Type" and "Group" columns (Group: the two organisations of the bands and grades chart)
EMP_TYPES = ("Permanent", "Contract", "Intern")
GROUPS = ("Tech", "Support")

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
# the company's full name, on the first line of every Excel / CSV download (the brand's display name is for the screens and e-mails)
EXPORT_COMPANY_NAME = "Sagarsoft (India) Limited"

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
