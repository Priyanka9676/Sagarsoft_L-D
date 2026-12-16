"""Bulk user upload (user.manage): validates the rows of the filled Excel template, matches them to the existing users and
creates or updates them. A value that is close to a listed one (designation, department, manager, ...) is mapped to it,
and Band, Grade and Group follow from the designation; every such change is reported back. The file is all or nothing: every row problem is collected as a message, and if there is even one
the whole file is rejected (ExcelValidationException listing every problem) and nothing is saved.

No query runs inside a loop: the rows are checked in memory against a few lookups made up front, and the changes are
written with one insert, one update, one token-epoch update and one token revoke for the whole file."""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import PurePath
from typing import Any

from fastapi import HTTPException, Request, UploadFile, status
from pydantic import EmailStr, TypeAdapter
from sqlalchemy.exc import IntegrityError

from ..core.config import get_settings
from ..core.utils import utcnow
from ..core.constants import ADMIN, EMP_TYPES, GROUPS, SUPER_ADMIN
from ..core.enums import Gender, RoleCode
from ..core.exceptions import ExcelValidationException
from ..models import Band, Grade
from ..repositories import audience as audience_repo, auth_tokens, users as repo
from ..schemas.admin import UserImportOut
from ..core.security import AuthContext, hash_password
from . import audience, audit, departments, user_excel, user_match
from .account_rank import outranks
from .emails import normalize_email
from .names import (
    CODE_RULE, DOJ_MIN_YEAR, EMAIL_MAX, EXPERIENCE_MAX, NAME_RULE, PLACE_MAX, PLACE_RULE, is_employee_code, is_person_name,
    is_place,
)

_EMAIL = TypeAdapter(EmailStr)
_GENDERS = {g.value: g for g in Gender}
_GENDER_ALIASES = {"m": "male", "f": "female"}
_STATUSES = {"active": True, "inactive": False}
_EMP_TYPE_ALIASES = {"internship": "Intern", "contractor": "Contract", "contractual": "Contract"}
_GROUP_ALIASES = {"technical": "Tech", "technology": "Tech"}
_DATE_FORMATS = ("%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%d-%b-%Y", "%d %b %Y")
_YEARS = re.compile(r"(\d+(?:\.\d+)?)\s*(?:years?|yrs?)?", re.IGNORECASE)
_EXCEL_EPOCH = date(1899, 12, 30)  # day 0 of Excel's date numbers

(H_EMP_TYPE, H_GROUP, H_CODE, H_NAME, H_DOJ, H_BAND, H_GRADE, H_DESIGNATION, H_L1, H_L2, H_CLIENT, H_EXPERIENCE, H_EMAIL,
 H_DEPARTMENT, H_LOCATION, H_GENDER, H_STATUS) = user_excel.HEADERS

MISMATCH = f"{H_CODE} and {H_EMAIL} do not match the existing employee; they cannot be changed from Excel"
MANAGER_RULE = "is not an active Admin, HR or Manager in the system"

Problems = list[tuple[int, str]]  # (Excel row number, message)


@dataclass
class _Row:
    number: int
    name: str | None
    group: str  # as typed, like band and grade: only compared with what the designation gives
    band: str
    grade: str
    designation: str | None
    l1: str  # as typed
    l2: str
    client: str | None
    department: str | None
    location: str | None
    code: str | None = None  # exactly as typed
    email: str | None = None  # normalised
    emp_type: str | None = None
    doj: date | None = None
    experience: float | None = None
    gender: Gender | None = None
    active: bool | None = None
    manager_id: int | None = None  # who l1 / l2 name, filled in once the managers are loaded
    l2_manager_id: int | None = None
    notes: list[str] = field(default_factory=list)  # values changed or ignored, told to the uploader
    valid: bool = True  # False when the row has a format problem or repeats a value: only its code / email are still checked


def _bad(problems: Problems, number: int, message: str) -> None:
    problems.append((number, f"Row {number}: {message}"))


def _text(value, *, trim: bool = True) -> str:
    """A cell as text, trimmed unless `trim` is False. Excel stores 1234 as the number 1234.0, which must read as '1234'."""
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    return str(value).strip() if trim else str(value)


def _noted(r: _Row, message: str) -> None:
    r.notes.append(f"Row {r.number}: {message}")


def _changed(r: _Row, header: str, typed: str, used: str) -> None:
    """A note, unless only case, spaces or punctuation differ."""
    if user_match.key(typed) != user_match.key(used):
        _noted(r, f"{header} '{typed}' was changed to '{used}'")


def _date(value) -> date | None:
    """A date cell, a date number or a day-first date typed as text; None when it is none of these."""
    found = None
    if isinstance(value, datetime):
        found = value.date()
    elif isinstance(value, date):
        found = value
    elif isinstance(value, (int, float)):
        found = _EXCEL_EPOCH + timedelta(days=int(value)) if 0 < value < 100_000 else None
    else:
        for pattern in _DATE_FORMATS:
            try:
                found = datetime.strptime(str(value).strip(), pattern).date()
                break
            except ValueError:
                continue
    return found if found and DOJ_MIN_YEAR <= found.year <= utcnow().year + 1 else None


def _years(value: str) -> float | None:
    match = _YEARS.fullmatch(value)
    years = round(float(match.group(1)), 1) if match else None
    return years if years is not None and years <= EXPERIENCE_MAX else None


def _parse(number: int, cells: tuple, problems: Problems) -> _Row:
    """The row's values, with every format problem recorded in `problems` (and `valid` False). Only what needs no
    database is checked here; the names are mapped to the lists later. A code or email with a bad format is dropped from
    the row, so it is never looked up."""
    cell = dict(zip(user_excel.HEADERS, cells))
    text = {header: _text(value) for header, value in cell.items()}
    name, code, email, state = text[H_NAME], text[H_CODE], text[H_EMAIL], text[H_STATUS]
    r = _Row(
        number=number, name=name or None, group=text[H_GROUP], band=text[H_BAND], grade=text[H_GRADE],
        designation=text[H_DESIGNATION] or None, l1=text[H_L1], l2=text[H_L2], client=text[H_CLIENT] or None,
        department=text[H_DEPARTMENT] or None, location=text[H_LOCATION] or None,
    )
    before = len(problems)

    if not name:
        _bad(problems, number, f"{H_NAME} is required")
    elif not is_person_name(name):
        _bad(problems, number, f"{H_NAME} {NAME_RULE}")
    if code:
        if is_employee_code(code):
            r.code = code
        else:
            _bad(problems, number, f"{H_CODE} {CODE_RULE}")
    if email:
        try:
            if len(email) > EMAIL_MAX:
                raise ValueError
            r.email = normalize_email(str(_EMAIL.validate_python(email)))
        except ValueError:
            _bad(problems, number, f"{H_EMAIL} is not a valid email address")
    if not (code or email):
        _bad(problems, number, f"Enter an {H_CODE} or a {H_EMAIL}")

    if text[H_EMP_TYPE]:
        r.emp_type = user_match.closest(text[H_EMP_TYPE], EMP_TYPES, aliases=_EMP_TYPE_ALIASES)
        if r.emp_type is None:
            _bad(problems, number, f"{H_EMP_TYPE} must be one of: {', '.join(EMP_TYPES)}")
        else:
            _changed(r, H_EMP_TYPE, text[H_EMP_TYPE], r.emp_type)
    if text[H_GENDER]:
        gender = user_match.closest(text[H_GENDER], list(_GENDERS), aliases=_GENDER_ALIASES)
        if gender is None:
            _bad(problems, number, f"{H_GENDER} must be one of: {', '.join(_GENDERS)}")
        else:
            r.gender = _GENDERS[gender]
            _changed(r, H_GENDER, text[H_GENDER], gender)
    if text[H_DOJ]:
        r.doj = _date(cell[H_DOJ])
        if r.doj is None:
            _bad(problems, number, f"{H_DOJ} must be a date (dd-mm-yyyy)")
    if text[H_EXPERIENCE]:
        r.experience = _years(text[H_EXPERIENCE])
        if r.experience is None:
            _bad(problems, number, f"{H_EXPERIENCE} must be a number of years from 0 to {EXPERIENCE_MAX}")
    r.active = _STATUSES.get(state.lower())
    if not state:
        _bad(problems, number, f"{H_STATUS} is required")
    elif r.active is None:
        _bad(problems, number, f"{H_STATUS} must be Active or Inactive")

    r.valid = len(problems) == before
    return r


def _repeats(parsed: list[_Row]) -> Problems:
    """Rows that repeat an Employee Code or email used by an earlier row of the same file, with the earlier row named; each
    such row is marked not valid. Pure Python: this runs before anything is looked up in the database."""
    first_code: dict[str, int] = {}
    first_email: dict[str, int] = {}
    found: Problems = []
    for r in parsed:
        seen_code = first_code.get(r.code) if r.code else None
        seen_email = first_email.get(r.email) if r.email else None
        if seen_code:
            _bad(found, r.number, f"{H_CODE} '{r.code}' is repeated: it is already used in row {seen_code}")
            r.valid = False
        if seen_email:
            _bad(found, r.number, f"{H_EMAIL} '{r.email}' is repeated: it is already used in row {seen_email}")
            r.valid = False
        if r.code:
            first_code.setdefault(r.code, r.number)
        if r.email:
            first_email.setdefault(r.email, r.number)
    return found


def _rejected(problems: Problems) -> ExcelValidationException:
    """The whole file refused: every problem, in row order (a row with several problems appears several times)."""
    errors = [m for _, m in sorted(problems, key=lambda p: p[0])]
    return ExcelValidationException(errors, "The file has errors, so nothing was imported")


@dataclass
class _Lookups:
    """What the rows are matched against, read from the database once."""
    employee: Any  # the Employee role
    admin: Any  # the Admin role, None if there is none
    ranked: dict  # role id -> code, of the roles only some may manage (account_rank)
    by_code: dict  # codes and emails are unique
    by_email: dict
    departments: list[str]  # the active ones
    titles: dict  # job title -> (group, band, grade), the last two None when the chart has no such box
    locations: list[str]  # what users already have; a new one is allowed
    clients: list[str]
    managers: list  # the users an employee may report to


@dataclass
class _Plan:
    """What the file will do, built row by row in memory. Nothing is written until every row has been accepted."""
    active_admins: int
    problems: Problems
    corrections: list[str] = field(default_factory=list)
    new_users: list[dict] = field(default_factory=list)
    updates: list[dict] = field(default_factory=list)
    deactivated: list[int] = field(default_factory=list)
    unchanged: int = 0
    handled: dict[int, int] = field(default_factory=dict)  # existing user id -> the row that already covered them
    default_hash: str | None = None


def _titles(db) -> dict[str, tuple[str, str | None, str | None]]:
    bands = {row.id: row.name for row in audience_repo.chart_rows(db, Band)}
    grades = {row.id: row.name for row in audience_repo.chart_rows(db, Grade)}
    return {t.name: (t.org, bands.get(t.band_id), grades.get(t.grade_id)) for t in audience_repo.titles(db)}


def _load(ctx: AuthContext, rows: list[_Row], problems: Problems) -> tuple[_Lookups, _Plan]:
    """The lookups: a fixed number of queries, whatever the number of rows."""
    db = ctx.db
    repo.lock_users(db)
    roles = repo.roles_by_codes(db, [RoleCode.EMPLOYEE.value, ADMIN, SUPER_ADMIN])
    employee, admin = roles.get(RoleCode.EMPLOYEE.value), roles.get(ADMIN)
    if employee is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown role")
    emails = {r.email for r in rows if r.email}
    look = _Lookups(
        employee, admin, {r.id: code for code, r in roles.items() if code in (ADMIN, SUPER_ADMIN)},
        by_code={u.employee_code: u for u in repo.users_by_employee_codes(db, {r.code for r in rows if r.code})},
        by_email={u.email: u for u in repo.users_by_emails(db, emails)},
        departments=list(departments.by_lower_name(db).values()),
        titles=_titles(db),
        locations=repo.distinct_locations(db),
        clients=repo.distinct_clients(db),
        managers=[u for u, _ in repo.reporting_candidates(db)],
    )
    plan = _Plan(
        active_admins=repo.count_active_with_role(db, admin.id) if admin else 0,
        problems=problems,
    )
    return look, plan


def _match(r: _Row, look: _Lookups, problems: Problems) -> tuple[bool, Any]:
    """(can the row go on, the existing user it refers to or None for a new employee). A code and email
    that name two different users stop the row: it is never updated or created."""
    by_c = look.by_code.get(r.code) if r.code else None
    by_e = look.by_email.get(r.email) if r.email else None
    if by_c and by_e and by_c.id != by_e.id:
        _bad(problems, r.number, MISMATCH)
        return False, None
    return True, by_c or by_e


def _check_location(r: _Row, user, look: _Lookups, problems: Problems) -> None:
    """A location close to one already in use becomes it; a new one must follow the place rule."""
    if not r.location:
        return
    if user and user.location and r.location.lower() == user.location.strip().lower():
        r.location = user.location
        return
    known = user_match.closest(r.location, look.locations, cutoff=0.9)
    if known:
        _changed(r, H_LOCATION, r.location, known)
        r.location = known
    elif not is_place(r.location):
        _bad(problems, r.number, f"{H_LOCATION} {PLACE_RULE}")
        r.valid = False


def _check_department(r: _Row, user, look: _Lookups, problems: Problems) -> bool:
    """The row's department becomes the listed spelling. False, with the problem recorded, when none is meant; the value
    an existing user already has is kept."""
    if not r.department:
        return True
    current = user.department if user else None
    if current and r.department.lower() == current.strip().lower():
        r.department = current
        return True
    name = user_match.closest(r.department, look.departments, short=True)
    if name is None:
        _bad(problems, r.number, f"{H_DEPARTMENT} {departments.DEPARTMENT_RULE}")
        return False
    _changed(r, H_DEPARTMENT, r.department, name)
    r.department = name
    return True


def _without_group(value: str, look: _Lookups, group: str | None) -> list[str]:
    """The titles `value` names once their "(Tech)" / "(Support)" is left out, narrowed by the row's Group."""
    return [
        name for name, (org, _, _) in look.titles.items()
        if name.endswith(")") and user_match.key(name.rsplit("(", 1)[0]) == user_match.key(value) and group in (None, org)
    ]


def _check_designation(r: _Row, user, look: _Lookups, problems: Problems) -> bool:
    """The row's designation becomes the listed title, as _check_department does for the department."""
    if not r.designation:
        return True
    typed = r.designation
    current = user.designation if user else None
    if current and typed.lower() == current.strip().lower():
        r.designation = current
        return True
    name = user_match.closest(typed, look.titles, cutoff=None)
    if name is None:
        group = user_match.closest(r.group, GROUPS, short=True, aliases=_GROUP_ALIASES) if r.group else None
        found = _without_group(typed, look, group)
        if len(found) > 1:
            _bad(problems, r.number, f"{H_DESIGNATION} '{typed}' is in both groups; fill {H_GROUP} or pick from the drop-down")
            return False
        name = found[0] if found else user_match.closest(typed, look.titles)
    if name is None:
        _bad(problems, r.number, f"{H_DESIGNATION} {audience.DESIGNATION_RULE}")
        return False
    _changed(r, H_DESIGNATION, typed, name)
    r.designation = name
    return True


def _find_manager(r: _Row, header: str, typed: str, look: _Lookups, problems: Problems) -> Any:
    """Who `typed` means: "Name (Emp ID)" as the drop-down lists it, an Emp ID, an email or a name (a small spelling
    mistake is mapped). None, with the problem recorded, when nobody or more than one person fits."""
    bracket = re.fullmatch(r"(.*)\(([^()]+)\)", typed)
    for wanted in ([bracket.group(2)] if bracket else []) + [typed]:
        wanted = wanted.strip().lower()
        found = [u for u in look.managers if wanted in ((u.employee_code or "").lower(), (u.email or "").lower())]
        if len(found) == 1:
            return found[0]
    name = bracket.group(1).strip() if bracket else typed
    same = [u for u in look.managers if user_match.key(u.name) == user_match.key(name)]
    if not same:
        close = user_match.closest(name, {u.name for u in look.managers}, cutoff=0.9)
        same = [u for u in look.managers if u.name == close]
        if len(same) == 1:
            _changed(r, header, typed, close)
    if len(same) == 1:
        return same[0]
    if same:
        _bad(problems, r.number, f"{header} '{typed}' matches several people; pick one from the drop-down")
    else:
        _bad(problems, r.number, f"{header} '{typed}' {MANAGER_RULE}")
    return None


def _check_managers(r: _Row, user, look: _Lookups, problems: Problems) -> bool:
    ok = True
    for header, typed, attribute in ((H_L1, r.l1, "manager_id"), (H_L2, r.l2, "l2_manager_id")):
        if not typed:
            continue
        manager = _find_manager(r, header, typed, look, problems)
        if manager is not None and user is not None and manager.id == user.id:
            _bad(problems, r.number, f"{header} cannot be the employee themselves")
            manager = None
        if manager is None:
            ok = False
        else:
            setattr(r, attribute, manager.id)
    return ok


def _check_client(r: _Row, look: _Lookups, problems: Problems) -> bool:
    """A client typed with another case or punctuation takes the spelling in use; any other is a new client."""
    if not r.client:
        return True
    r.client = user_match.closest(r.client, look.clients, cutoff=None) or r.client
    if len(r.client) > PLACE_MAX:
        _bad(problems, r.number, f"{H_CLIENT} can have at most {PLACE_MAX} characters")
        return False
    return True


def _check_chart(r: _Row, user, look: _Lookups) -> None:
    """Group, Band and Grade are not stored: they follow from the designation, so a different one is only reported."""
    designation = r.designation or (user.designation if user else None)
    placed = look.titles.get(designation)
    for index, (header, typed) in enumerate(((H_GROUP, r.group), (H_BAND, r.band), (H_GRADE, r.grade))):
        if not typed:
            continue
        real = placed[index] if placed else None
        if real is None:
            _noted(r, f"{header} '{typed}' was ignored: it comes from a listed {H_DESIGNATION}")
        elif user_match.key(typed) != user_match.key(real):
            _noted(r, f"{header} '{typed}' was changed to '{real}' (from the {H_DESIGNATION} '{designation}')")


def _check_lists(r: _Row, user, look: _Lookups, problems: Problems) -> bool:
    """Every listed column is checked, so one upload reports every problem."""
    results = [
        _check_department(r, user, look, problems), _check_designation(r, user, look, problems),
        _check_managers(r, user, look, problems), _check_client(r, look, problems),
    ]
    if not all(results):
        return False
    _check_chart(r, user, look)
    return True


def _add_new(r: _Row, ctx: AuthContext, look: _Lookups, plan: _Plan) -> None:
    """A new employee (everything but the name, status and an identifier may stay empty)."""
    plan.default_hash = plan.default_hash or hash_password(get_settings().lms_bulk_import_default_password)  # once per upload
    plan.new_users.append({
        "employee_code": r.code, "name": r.name, "email": r.email, "password_hash": plan.default_hash, "role_id": look.employee.id,
        "designation": r.designation, "location": r.location, "department": r.department, "gender": r.gender,
        "emp_type": r.emp_type, "date_of_joining": r.doj, "manager_user_id": r.manager_id,
        "l2_manager_user_id": r.l2_manager_id, "client": r.client, "total_experience": r.experience,
        "is_active": r.active, "created_by": ctx.user_id, "modified_by": ctx.user_id,
    })
    plan.corrections += r.notes


def _change_status(r: _Row, user, look: _Lookups, plan: _Plan) -> bool:
    """Activate or deactivate the user as the row says. False, with the problem recorded, when that is not allowed."""
    if r.active == user.is_active:
        return True
    is_admin = look.admin is not None and user.role_id == look.admin.id
    if r.active:  # reactivated
        plan.active_admins += is_admin
    else:  # deactivated
        if is_admin and plan.active_admins <= 1:
            _bad(plan.problems, r.number, "The last active admin cannot be deactivated")
            return False
        plan.active_admins -= is_admin
        plan.deactivated.append(user.id)
    return True


def _update_existing(r: _Row, user, ctx: AuthContext, look: _Lookups, plan: _Plan, now) -> None:
    """An existing employee: everything but the role and password can change, and a missing Emp ID or email can be added;
    one that is already set can never be changed."""
    if (r.code and user.employee_code and user.employee_code != r.code) or (r.email and user.email and user.email != r.email):
        _bad(plan.problems, r.number, MISMATCH)
        return
    if user.id in plan.handled:
        _bad(plan.problems, r.number, f"This employee was already updated in row {plan.handled[user.id]}")
        return
    # the values the user ends up with: an empty cell keeps what is stored
    values = {
        "name": r.name or user.name,
        "designation": r.designation or user.designation, "location": r.location or user.location,
        "department": r.department or user.department, "gender": r.gender or user.gender, "is_active": r.active,
        "employee_code": user.employee_code or r.code, "email": user.email or r.email,
        "emp_type": r.emp_type or user.emp_type, "date_of_joining": r.doj or user.date_of_joining,
        "manager_user_id": r.manager_id or user.manager_user_id,
        "l2_manager_user_id": r.l2_manager_id or user.l2_manager_user_id, "client": r.client or user.client,
        "total_experience": user.total_experience if r.experience is None else r.experience,
    }
    changes = any(getattr(user, field_name) != value for field_name, value in values.items())
    refused = outranks(look.ranked.get(user.role_id, ""), ctx.role_code) if changes else None
    if refused:
        _bad(plan.problems, r.number, refused)
        return
    if not _change_status(r, user, look, plan):
        return
    plan.handled[user.id] = r.number
    plan.corrections += r.notes
    if not changes:
        plan.unchanged += 1
        return
    plan.updates.append({
        "b_id": user.id, **{f"b_{field_name}": value for field_name, value in values.items()},
        "b_modified_by": ctx.user_id, "b_modified_at": now,
    })


def _decide(r: _Row, ctx: AuthContext, look: _Lookups, plan: _Plan, now) -> None:
    """What one row does: create a new employee, update an existing one, or add problems to the plan."""
    ok, user = _match(r, look, plan.problems)
    _check_location(r, user, look, plan.problems)
    if ok and not _check_lists(r, user, look, plan.problems):
        return
    if not ok or not r.valid:  # a row that is not valid has its own problems listed; the match checks were the only ones left
        return
    if user is None:
        _add_new(r, ctx, look, plan)
    else:
        _update_existing(r, user, ctx, look, plan, now)


def _save(ctx: AuthContext, request: Request, plan: _Plan, now) -> None:
    """Write everything: one statement per kind of change, then commit."""
    db = ctx.db
    try:
        repo.add_many(db, plan.new_users)
    except IntegrityError:  # another request took one of the codes / emails after we looked
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, "An Employee Code or email was taken by another account while the file was processed; upload again"
        )
    repo.update_many(db, plan.updates)
    repo.bump_token_epoch(db, plan.deactivated)
    auth_tokens.revoke_users_tokens(db, plan.deactivated, now)
    audit.record(
        db, request, action="users_imported", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="user",
        details={"created": len(plan.new_users), "updated": len(plan.updates), "unchanged": plan.unchanged},
    )
    db.commit()


def import_users(ctx: AuthContext, request: Request, upload: UploadFile) -> UserImportOut:
    raw = user_excel.read_rows(upload)  # a file that cannot be used at all raises ExcelValidationException here
    problems: Problems = []
    rows = [_parse(number, cells, problems) for number, cells in raw]
    problems += _repeats(rows)
    # every row is still checked against the database below (a row that is not valid only for its code / email), so one
    # upload reports format problems, repeats and mismatches together instead of making the user fix the file again and
    # again
    look, plan = _load(ctx, rows, problems)
    now = utcnow()
    for r in rows:
        _decide(r, ctx, look, plan, now)

    if problems:  # something only the database could show (a mismatch): save nothing
        ctx.db.rollback()  # nothing has been written yet; this ends the transaction and releases the lock
        raise _rejected(problems)
    _save(ctx, request, plan, now)
    return UserImportOut(
        file_name=PurePath((upload.filename or "").replace("\\", "/")).name, rows_processed=len(raw),
        created=len(plan.new_users), updated=len(plan.updates), skipped=plan.unchanged, corrections=plan.corrections,
    )
