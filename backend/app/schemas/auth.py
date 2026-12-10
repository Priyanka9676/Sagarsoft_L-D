from pydantic import AliasChoices, Field

from .common import CamelModel


class LoginIn(CamelModel):
    # an employee code or an email; `employeeCode` / `email` are accepted for older clients
    identifier: str = Field(min_length=1, max_length=255, validation_alias=AliasChoices("identifier", "employeeCode", "email"))
    password: str = Field(min_length=1, max_length=200)


class OrganizationOut(CamelModel):
    """The organisation, sent as `tenant` (the web app reads that key). `id` and `enableHrPolicies` are constants kept so
    the web app keeps working: there is one organisation and General Policy Documents is always on."""
    id: int = 1
    code: str
    name: str
    enable_hr_policies: bool = True
    # the organisation's time zone (IANA name): what a user who has not chosen their own sees times in
    time_zone: str = "UTC"


class MeOut(CamelModel):
    id: int
    employee_code: str | None = None  # null for email-only users
    name: str
    role: str  # super_admin | admin | l_and_d | hr | manager | employee
    role_name: str = ""  # Super Admin | Admin | L&D | HR | Manager | Employee
    tenant: OrganizationOut
    privileges: list[str]  # what the role may do (fixed per role; the web app's menus read it)
    time_zone: str | None = None  # the user's own choice (IANA name); None = the organisation's (tenant.timeZone)


class LoginOut(CamelModel):
    access_token: str
    expires_in: int
    user: MeOut


class TokenOut(CamelModel):
    access_token: str
    expires_in: int


class ChangePasswordIn(CamelModel):
    current_password: str = Field(min_length=1, max_length=200)
    new_password: str = Field(min_length=1, max_length=200)
