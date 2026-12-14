"""Who may manage whose account. user.manage opens the Users screen; this stops it from being a way up: Super Admin
accounts are managed only by a Super Admin, Admin accounts only by an Admin or a Super Admin. Without it, anyone with
user.manage could reset a Super Admin's password (and be told the new one) or give themselves that role."""
from fastapi import HTTPException, status

from ..core.constants import ADMIN, SUPER_ADMIN

_RANK = {SUPER_ADMIN: 2, ADMIN: 1}  # every other role: 0
_REFUSAL = {
    SUPER_ADMIN: "Only a Super Admin can manage Super Admin accounts and roles",
    ADMIN: "Only an Admin or a Super Admin can manage Admin accounts and roles",
}


def outranks(role_code: str, actor_role_code: str) -> str | None:
    """None when the actor may manage that role, else the message to show."""
    return _REFUSAL[role_code] if _RANK.get(role_code, 0) > _RANK.get(actor_role_code, 0) else None


def require_may_manage(actor_role_code: str, *role_codes: str) -> None:
    for code in role_codes:
        problem = outranks(code, actor_role_code)
        if problem:
            raise HTTPException(status.HTTP_403_FORBIDDEN, problem)
