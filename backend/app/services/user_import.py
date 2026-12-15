"""Bulk user upload (user.manage): validates the rows of the filled Excel template, matches them to the existing users and
creates or updates them. The file is all or nothing: every row problem is collected as a message, and if there is even one
the whole file is rejected (ExcelValidationException listing every problem) and nothing is saved.

No query runs inside a loop: the rows are checked in memory against a few lookups made up front, and the changes are
written with one insert, one update, one token-epoch update and one token revoke for the whole file."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Any

from fastapi import HTTPException, Request, UploadFile, status
from pydantic import EmailStr, TypeAdapter
from sqlalchemy.exc import IntegrityError

from ..core.config import get_settings
from ..core.utils import utcnow
from ..core.constants import ADMIN, SUPER_ADMIN
from ..core.enums import Gender, RoleCode
from ..core.exceptions import ExcelValidationException
from ..repositories import auth_tokens, users as repo
from ..schemas.admin import UserImportOut
from ..core.security import AuthContext, hash_password
from . import audience, audit, departments, user_excel
from .account_rank import outranks
from .emails import normalize_email
from .names import CODE_RULE, EMAIL_MAX, NAME_RULE, PLACE_RULE, is_employee_code, is_person_name, is_place

# Letters, digits and hyphens, as the create-user API allows. No "@": an identifier with one is taken for an email at login.
_EMAIL = TypeAdapter(EmailStr)
_GENDERS = {g.value: g for g in Gender}
_STATUSES = {"active": True, "inactive": False}
H_NAME, H_CODE, H_EMAIL, H_LOCATION, H_DEPARTMENT, H_DESIGNATION, H_GENDER, H_STATUS = user_excel.HEADERS

MISMATCH = "Employee Code and email do not match the existing employee; they cannot be changed from Excel"

Problems = list[tuple[int, str]]  # (Excel row number, message)


@dataclass
class _Row:
    number: int
    name: str | None
    code: str | None  # exactly as typed
    email: str | None  # normalised
    designation: str | None
    department: str | None
    location: str | None
    gender: Gender | None
    active: bool | None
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


def _parse(number: int, cells: tuple, problems: Problems) -> _Row:
    """The row's values in their final form, with every format problem recorded in `problems` (and `valid` False). Only
    formats are checked here; which fields are required depends on whether the employee is new, so that is decided after
    matching. A code or email with a bad format is dropped from the row, so it is never looked up."""
    name, code, email, location, department, designation, gender, state = (_text(c) for c in cells)
    before = len(problems)
    code_ok = bool(code) and is_employee_code(code)

    if not name:
        _bad(problems, number, f"{H_NAME} is required")
    elif not is_person_name(name):
        _bad(problems, number, f"{H_NAME} {NAME_RULE}")
    if code and not code_ok:
        _bad(problems, number, f"{H_CODE} {CODE_RULE}")
    normalised = None
    if email:
        try:
            if len(email) > EMAIL_MAX:
                raise ValueError
            normalised = normalize_email(str(_EMAIL.validate_python(email)))
        except ValueError:
            _bad(problems, number, f"{H_EMAIL} is not a valid email address")
    if not (code or email):
        _bad(problems, number, f"Enter an {H_CODE} or an {H_EMAIL}")
    for value, header in ((location, H_LOCATION),):
        if value and not is_place(value):
            _bad(problems, number, f"{header} {PLACE_RULE}")
    gender_value = _GENDERS.get(gender.lower()) if gender else None
    if gender and gender_value is None:
        _bad(problems, number, f"{H_GENDER} must be one of: {', '.join(_GENDERS)}")
    active = _STATUSES.get(state.lower()) if state else None
    if not state:
        _bad(problems, number, f"{H_STATUS} is required")
    elif active is None:
        _bad(problems, number, f"{H_STATUS} must be Active or Inactive")

    return _Row(number, name or None, code if code_ok else None, normalised, designation or None,
                department or None, location or None, gender_value, active, valid=len(problems) == before)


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
    departments: dict  # lower-case name -> name, of the active departments
    designations: dict  # the same for the job titles


@dataclass
class _Plan:
    """What the file will do, built row by row in memory. Nothing is written until every row has been accepted."""
    active_admins: int
    problems: Problems
    new_users: list[dict] = field(default_factory=list)
    updates: list[dict] = field(default_factory=list)
    deactivated: list[int] = field(default_factory=list)
    unchanged: int = 0
    handled: dict[int, int] = field(default_factory=dict)  # existing user id -> the row that already covered them
    default_hash: str | None = None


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
        departments=departments.by_lower_name(db),
        designations=audience.designations_by_lower_name(db),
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


def _check_listed(r: _Row, field_name: str, header: str, rule: str, known: dict, user, problems: Problems) -> bool:
    """The row's department / designation becomes the listed spelling. False, with the problem recorded, when it is not
    in the list; the value an existing user already has is kept."""
    value = getattr(r, field_name)
    if not value:
        return True
    current = getattr(user, field_name) if user else None
    if current and value.lower() == current.strip().lower():
        setattr(r, field_name, current)
        return True
    name = known.get(value.lower())
    if name is None:
        _bad(problems, r.number, f"{header} {rule}")
        return False
    setattr(r, field_name, name)
    return True


def _check_lists(r: _Row, user, look: _Lookups, problems: Problems) -> bool:
    """Both listed columns are checked, so one upload reports every problem."""
    ok = _check_listed(r, "department", H_DEPARTMENT, departments.DEPARTMENT_RULE, look.departments, user, problems)
    return _check_listed(r, "designation", H_DESIGNATION, audience.DESIGNATION_RULE, look.designations, user, problems) and ok


def _add_new(r: _Row, ctx: AuthContext, look: _Lookups, plan: _Plan) -> None:
    """A new employee (location, department, designation and gender may stay empty)."""
    plan.default_hash = plan.default_hash or hash_password(get_settings().lms_bulk_import_default_password)  # once per upload
    plan.new_users.append({
        "employee_code": r.code, "name": r.name, "email": r.email, "password_hash": plan.default_hash, "role_id": look.employee.id,
        "designation": r.designation, "location": r.location, "department": r.department, "gender": r.gender,
        "is_active": r.active, "created_by": ctx.user_id, "modified_by": ctx.user_id,
    })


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
    """An existing employee: name, designation, location, department, gender and status change, and a
    missing Employee Code or email can be added; one that is already set can never be changed."""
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
    }
    changes = any(getattr(user, field_name) != value for field_name, value in values.items())
    refused = outranks(look.ranked.get(user.role_id, ""), ctx.role_code) if changes else None
    if refused:
        _bad(plan.problems, r.number, refused)
        return
    if not _change_status(r, user, look, plan):
        return
    plan.handled[user.id] = r.number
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
        created=len(plan.new_users), updated=len(plan.updates), skipped=plan.unchanged,
    )
