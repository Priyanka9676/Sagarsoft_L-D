"""Field types for the request models: each one trims and checks its value with the rule in services/names.py, the same rule the
Excel import applies. A blank value means "not given" (None). Use them as `name: FullName`, `location: PlaceText = Field(None)`."""
from typing import Annotated

from pydantic import AfterValidator

from ..services.names import CODE_RULE, NAME_RULE, PLACE_RULE, is_employee_code, is_person_name, is_place


def _label(info) -> str:
    """'employee_code' -> 'Employee code', the start of the message: the rules read "can contain letters …"."""
    return info.field_name.replace("_", " ").capitalize()


def _code(v: str | None, info) -> str | None:
    v = v.strip() if v else None
    if v and not is_employee_code(v):
        raise ValueError(f"{_label(info)} {CODE_RULE}")
    return v or None


def _place(v: str | None, info) -> str | None:
    v = v.strip() if v else None
    if v and not is_place(v):
        raise ValueError(f"{_label(info)} {PLACE_RULE}")
    return v or None


def _trimmed(v: str | None) -> str | None:
    return (v.strip() or None) if v else None


def _full_name(v: str, info) -> str:
    v = v.strip()
    if not v:
        raise ValueError("Must not be blank")
    if not is_person_name(v):
        raise ValueError(f"{_label(info)} {NAME_RULE}")
    return v


CodeText = Annotated[str | None, AfterValidator(_code)]  # employee_code
PlaceText = Annotated[str | None, AfterValidator(_place)]  # location, designation
DepartmentText = Annotated[str | None, AfterValidator(_trimmed)]  # checked against the departments table by the service
FullName = Annotated[str, AfterValidator(_full_name)]  # name (never blank; optional on a patch: `FullName | None`)
