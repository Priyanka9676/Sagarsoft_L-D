"""Employee sync from the Azure directory (user.manage). It only ever adds: new employees are created, empty fields of
existing ones are filled, and an employee whose Microsoft account is disabled is deactivated. Nothing already filled in
is overwritten, no role changes and nobody is reactivated. A dry run reports the same result and saves nothing."""
from __future__ import annotations

import logging
import secrets

from fastapi import HTTPException, Request, status
from sqlalchemy.exc import IntegrityError

from ..core.enums import RoleCode
from ..core.security import AuthContext, hash_password
from ..core.utils import utcnow
from ..repositories import auth_tokens, users as repo
from ..schemas.admin import AzureSyncOut, AzureSyncUserOut
from . import audience, audit, azure, departments, user_match
from .account_rank import outranks
from .emails import normalize_email
from .names import EMAIL_MAX, is_employee_code, is_place

log = logging.getLogger("kanvas")

NOT_CONFIGURED = "Microsoft sync is not set up on the server"
NO_PERMISSION = (
    "Microsoft refused to list the users. In Azure, give the app the Microsoft Graph application permission "
    "User.Read.All and grant admin consent."
)
MOBILE_MAX = 20
NAME_MAX = 150
PART_MAX = 100


def _fetch() -> list[dict]:
    if not azure.is_configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, NOT_CONFIGURED)
    try:
        return azure.directory_users()
    except azure.AzureError as e:
        log.warning("Azure sync failed: %s", e)
        message = NO_PERMISSION if e.status == 403 else str(e)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, message) from None


def _clean(value, limit: int) -> str | None:
    return (str(value or "").strip()[:limit].strip()) or None


def _addresses(account: dict) -> list[str]:
    """The account's mail and sign-in name, as stored here (lower case), the mail first."""
    found: list[str] = []
    for value in (account.get("mail"), account.get("userPrincipalName")):
        value = str(value or "").strip()
        if "@" in value and "#EXT#" not in value and len(value) <= EMAIL_MAX:
            address = normalize_email(value)
            if address not in found:
                found.append(address)
    return found


def _profile(account: dict, departments_by_name: list[str], titles: list[str]) -> dict:
    """The directory's values in the form the users table accepts; None where it has none or it is not a listed one."""
    code = _clean(account.get("employeeId"), 61)
    location = _clean(account.get("officeLocation"), 120)
    mobile = _clean(account.get("mobilePhone"), MOBILE_MAX + 1)
    return {
        "employee_code": code if code and len(code) <= 60 and is_employee_code(code) else None,
        "first_name": _clean(account.get("givenName"), PART_MAX),
        "last_name": _clean(account.get("surname"), PART_MAX),
        "mobile_number": mobile if mobile and len(mobile) <= MOBILE_MAX else None,
        "department": user_match.closest(account.get("department") or "", departments_by_name, short=True),
        "designation": user_match.closest(account.get("jobTitle") or "", titles),
        "location": location if location and is_place(location) else None,
    }


def sync(ctx: AuthContext, request: Request, dry_run: bool) -> AzureSyncOut:
    accounts = _fetch()  # before the lock: nothing waits on Microsoft while other user changes are held up
    db = ctx.db
    repo.lock_users(db)
    employee = repo.active_role_by_code(db, RoleCode.EMPLOYEE.value)
    if employee is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown role")

    addresses = {a for account in accounts for a in _addresses(account)}
    codes = {c for account in accounts if (c := _clean(account.get("employeeId"), 61))}
    by_email = {u.email: u for u in repo.users_by_emails(db, addresses)}
    by_code = {u.employee_code: u for u in repo.users_by_employee_codes(db, codes)}
    managers = {u.email: u.id for u, _ in repo.reporting_candidates(db) if u.email}
    listed_departments = list(departments.by_lower_name(db).values())
    titles = list(audience.designations_by_lower_name(db).values())

    new_users: list[dict] = []
    changes: list[tuple] = []  # (user, {field: value})
    deactivate: list = []
    skipped: list[str] = []
    ignored = unchanged = 0
    seen_users: set[int] = set()
    seen_emails: set[str] = set()
    seen_codes: set[str] = set()
    password_hash = None

    for account in accounts:
        emails = _addresses(account)
        if account.get("userType") == "Guest" or not emails:
            ignored += 1
            continue
        label = f"{_clean(account.get('displayName'), NAME_MAX) or emails[0]} ({emails[0]})"
        values = _profile(account, listed_departments, titles)
        manager = account.get("manager") or {}
        manager_id = next((managers[a] for a in _addresses(manager) if a in managers), None)
        enabled = account.get("accountEnabled") is not False

        matched_email = next((by_email[a] for a in emails if a in by_email), None)
        matched_code = by_code.get(values["employee_code"]) if values["employee_code"] else None
        if matched_email and matched_code and matched_email.id != matched_code.id:
            skipped.append(f"{label}: the email and the employee ID belong to two different users")
            continue
        user = matched_email or matched_code

        if user is None:
            if not enabled:
                ignored += 1
                continue
            if any(a in seen_emails for a in emails):
                skipped.append(f"{label}: the email is used by another Microsoft account")
                continue
            seen_emails.update(emails)
            if values["employee_code"] in seen_codes:
                values["employee_code"] = None
            elif values["employee_code"]:
                seen_codes.add(values["employee_code"])
            # nobody knows this password: they sign in with Microsoft until an admin resets it
            password_hash = password_hash or hash_password(secrets.token_urlsafe(32))
            new_users.append({
                **values, "name": _clean(account.get("displayName"), NAME_MAX) or emails[0].split("@")[0],
                "email": emails[0], "password_hash": password_hash, "role_id": employee.id,
                "manager_user_id": manager_id, "is_active": True,
                "created_by": ctx.user_id, "modified_by": ctx.user_id,
            })
            continue

        if user.id in seen_users:
            skipped.append(f"{label}: another Microsoft account already matched this user")
            continue
        seen_users.add(user.id)
        role = repo.role_by_id(db, user.role_id)
        fill = {field: value for field, value in values.items() if value and not getattr(user, field)}
        if "employee_code" in fill and fill["employee_code"] in seen_codes:
            del fill["employee_code"]
        if not user.email and emails[0] not in seen_emails and emails[0] not in by_email:
            fill["email"] = emails[0]
        if manager_id and not user.manager_user_id and manager_id != user.id:
            fill["manager_user_id"] = manager_id
        leaving = not enabled and user.is_active
        if leaving and role.code != RoleCode.EMPLOYEE.value:
            skipped.append(f"{label}: disabled in Microsoft, but is not an Employee here; deactivate by hand if wanted")
            leaving = False
        if not fill and not leaving:
            unchanged += 1
            continue
        refused = outranks(role.code, ctx.role_code)
        if refused:
            skipped.append(f"{label}: {refused}")
            continue
        seen_codes.update([fill["employee_code"]] if "employee_code" in fill else [])
        seen_emails.update([fill["email"]] if "email" in fill else [])
        if fill:
            changes.append((user, fill))
        if leaving:
            deactivate.append(user)

    result = AzureSyncOut(
        dry_run=dry_run, accounts=len(accounts), created=len(new_users),
        updated=len({u.id for u, _ in changes}), deactivated=len(deactivate), unchanged=unchanged, ignored=ignored,
        skipped=skipped,
        new_users=[AzureSyncUserOut(name=r["name"], email=r["email"]) for r in new_users],
        deactivated_users=[AzureSyncUserOut(name=u.name, email=u.email or "") for u in deactivate],
    )
    if dry_run:
        db.rollback()  # nothing was written; this releases the lock
        return result

    try:
        repo.add_many(db, new_users)
        for user, fill in changes:
            for field, value in fill.items():
                setattr(user, field, value)
            user.modified_by = ctx.user_id
        ids = [u.id for u in deactivate]
        for user in deactivate:
            user.is_active, user.modified_by = False, ctx.user_id
        db.flush()
    except IntegrityError:  # another request took one of the codes / emails after we looked
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "A user was changed while the sync ran; run it again")
    repo.bump_token_epoch(db, ids)
    auth_tokens.revoke_users_tokens(db, ids, utcnow())
    audit.record(
        db, request, action="users_synced_azure", actor_user_id=ctx.user_id, actor_role=ctx.role_code, entity_type="user",
        details={"created": result.created, "updated": result.updated, "deactivated": result.deactivated},
    )
    db.commit()
    return result
