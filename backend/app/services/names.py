"""Small pure helpers for user input. The rules of a user's name, employee code, location, department and designation live
here, so the Excel import and the create / edit API apply exactly the same ones."""
import re

_PLACE = re.compile(r"(?:[^\W_]|-)+(?: (?:[^\W_]|-)+)*")  # letters, digits and hyphens, one space between words

_CODE = re.compile(r"[A-Za-z0-9-]+")  # letters, digits and hyphens
_NAME = re.compile(r"[^\W\d_]+( [^\W\d_]+)*")  # letters only, one space between words

CODE_MAX = 60  # lms.users.employee_code is VARCHAR(60)
CODE_RULE = f"can contain letters, numbers and hyphens only (at most {CODE_MAX} characters)"
NAME_MAX = 150  # lms.users.name is VARCHAR(150)
NAME_RULE = f"must be letters only, with a single space between words (at most {NAME_MAX} characters)"
EMAIL_MAX = 255  # lms.users.email
PLACE_MAX = 120  # lms.users.location / department / designation are VARCHAR(120)
PLACE_RULE = f"can contain letters, numbers and hyphens only, with a single space between words (at most {PLACE_MAX} characters)"


def is_place(value: str) -> bool:
    """True for a location, department or designation that follows PLACE_RULE (already trimmed, not empty)."""
    return len(value) <= PLACE_MAX and _PLACE.fullmatch(value) is not None


def is_employee_code(value: str) -> bool:
    """True for an employee code that follows CODE_RULE (already trimmed, not empty). Saved exactly as typed."""
    return len(value) <= CODE_MAX and _CODE.fullmatch(value) is not None


def is_person_name(value: str) -> bool:
    """True for a name that follows NAME_RULE (already trimmed, not empty)."""
    return len(value) <= NAME_MAX and _NAME.fullmatch(value) is not None

DOJ_MIN_YEAR = 1950  # date of joining: from here up to next year
EXPERIENCE_MAX = 60  # total experience, in years
