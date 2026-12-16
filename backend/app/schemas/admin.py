from datetime import date
from typing import Literal

from pydantic import EmailStr, Field, field_validator, model_validator

from ..core.enums import Gender, RoleCode
from ..services.names import CODE_MAX, EXPERIENCE_MAX, NAME_MAX, PLACE_MAX
from .validators import CodeText, FullName, JoiningDate, ListedText, PlaceText, TrimmedText
from .common import CamelModel, UtcDateTime


EmpType = Literal["Permanent", "Contract", "Intern"]  # core.constants.EMP_TYPES


class UserOut(CamelModel):
    id: int
    employee_code: str | None = None
    name: str
    first_name: str | None = None
    middle_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    role_code: str
    role_id: int
    department: str | None = None
    location: str | None = None
    designation: str | None = None
    gender: Gender | None = None
    manager_user_id: int | None = None
    manager_name: str | None = None  # name of the person in manager_user_id ("Reporting to"), for display
    l2_manager_user_id: int | None = None
    l2_manager_name: str | None = None
    emp_type: str | None = None
    date_of_joining: date | None = None
    client: str | None = None
    total_experience: float | None = None  # years
    is_active: bool
    last_login: UtcDateTime | None = None
    created_at: UtcDateTime | None = None


class ReportingToOut(CamelModel):
    """One entry of the "Reporting to" dropdown: an active admin, HR or manager."""
    id: int
    name: str
    role_code: str
    role_name: str


class UserFilterOptionsOut(CamelModel):
    locations: list[str]
    departments: list[str]
    bands: list[str] = []  # the bands and grades chart, in chart order
    grades: list[str] = []


class UserCreatedOut(UserOut):
    temporary_password: str


class UserImportOut(CamelModel):
    """Result of a bulk user upload that was saved. The upload is all or nothing: a file with any row problem is refused with a
    422 listing every problem, so a saved upload has the file name and counts only."""
    file_name: str  # the uploaded file, without any folder
    rows_processed: int  # filled-in rows of the file (empty rows are not counted): created + updated + skipped
    created: int
    updated: int
    skipped: int  # matched an existing user and nothing differed, so the row was left as it is
    corrections: list[str] = []  # "Row 4: ..." for every value that was changed or ignored to match the lists


class AzureSyncUserOut(CamelModel):
    name: str
    email: str


class AzureSyncOut(CamelModel):
    """What an employee sync from the Azure directory did, or would do when `dry_run`."""
    dry_run: bool
    accounts: int  # read from Microsoft
    created: int
    updated: int
    deactivated: int
    unchanged: int
    ignored: int  # guests, accounts without an email, and disabled accounts that have no user here
    skipped: list[str] = []  # "Name (email): why" for every account that needs a person to look at it
    new_users: list[AzureSyncUserOut] = []
    deactivated_users: list[AzureSyncUserOut] = []


class UserCreateIn(CamelModel):
    employee_code: CodeText = Field(None, max_length=CODE_MAX)
    name: FullName = Field(min_length=1, max_length=NAME_MAX)  # full name
    first_name: str | None = Field(None, min_length=1, max_length=100)
    middle_name: str | None = Field(None, max_length=100)
    last_name: str | None = Field(None, min_length=1, max_length=100)
    email: EmailStr | None = None
    role_code: RoleCode
    department: ListedText = Field(None, max_length=PLACE_MAX)
    location: PlaceText = Field(None, max_length=PLACE_MAX)
    designation: ListedText = Field(None, max_length=PLACE_MAX)
    gender: Gender | None = None
    manager_user_id: int | None = None
    l2_manager_user_id: int | None = None
    emp_type: EmpType | None = None
    date_of_joining: JoiningDate = None
    client: TrimmedText = Field(None, max_length=PLACE_MAX)
    total_experience: float | None = Field(None, ge=0, le=EXPERIENCE_MAX)

    @field_validator("first_name", "last_name", "middle_name")
    @classmethod
    def _strip_name(cls, v: str | None, info) -> str | None:
        v = v.strip() if v else v
        if not v and info.field_name != "middle_name" and v is not None:
            raise ValueError("Must not be blank")
        return v or None

    @field_validator("email", mode="before")
    @classmethod
    def _blank_email(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @model_validator(mode="after")
    def _has_an_identifier(self):
        if not (self.employee_code or self.email):
            raise ValueError("Enter an employee code or an email")
        return self


class UserPatchIn(CamelModel):
    """Only the fields present in the body are changed (explicit null clears an optional field)."""
    employee_code: CodeText = Field(None, max_length=CODE_MAX)
    name: FullName | None = Field(None, min_length=1, max_length=NAME_MAX)
    first_name: str | None = Field(None, min_length=1, max_length=100)
    middle_name: str | None = Field(None, max_length=100)
    last_name: str | None = Field(None, min_length=1, max_length=100)
    email: EmailStr | None = None
    role_code: RoleCode | None = None
    department: ListedText = Field(None, max_length=PLACE_MAX)
    location: PlaceText = Field(None, max_length=PLACE_MAX)
    designation: ListedText = Field(None, max_length=PLACE_MAX)
    gender: Gender | None = None
    manager_user_id: int | None = None
    l2_manager_user_id: int | None = None
    emp_type: EmpType | None = None
    date_of_joining: JoiningDate = None
    client: TrimmedText = Field(None, max_length=PLACE_MAX)
    total_experience: float | None = Field(None, ge=0, le=EXPERIENCE_MAX)
    is_active: bool | None = None

    @field_validator("email", mode="before")
    @classmethod
    def _blank_email(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @field_validator("first_name", "last_name", "middle_name")
    @classmethod
    def _strip_name(cls, v: str | None, info) -> str | None:
        v = v.strip() if v else v
        if not v and info.field_name != "middle_name" and v is not None:
            raise ValueError("Must not be blank")
        return v or None


class TempPasswordOut(CamelModel):
    temporary_password: str


class RoleOut(CamelModel):
    id: int
    code: str
    name: str
    privileges: list[str]


class PrivilegeOut(CamelModel):
    id: int
    code: str
    name: str
    module: str
    description: str = ""


class RolePrivilegesIn(CamelModel):
    privileges: list[str] = Field(max_length=200)


class SettingsOut(CamelModel):
    batch_approval_required: bool
    cert_valid_months: int


class SettingsIn(CamelModel):
    batch_approval_required: bool
    cert_valid_months: int = Field(ge=0, le=120)


# Notification templates and the notification history: app/notifications/schemas.py


# ---- certificate templates (Admin Panel > Certificate)
from .certificates import (  # noqa: E402  (the platform's template shape, shared with the Kanvas page)
    CertificateTemplateOut,
)


class TenantCertificateTemplateOut(CertificateTemplateOut):
    """A template as the tenant's Admin Panel > Certificate lists it: Kanvas's (to use or start from, never to change)
    or the tenant's own (made and edited there)."""

    owner: Literal["kanvas", "tenant"]
    used_by: list[str] = Field(default_factory=list)  # the tenant's courses that issue it


class CertificateImageOut(CamelModel):
    image: str  # the upload's preview URL, to send as a template's logo, tenant_logo or background_image


class CertificateSignatureOut(CamelModel):
    signature_image: str  # the upload's preview URL, to send as a signature slot's image


class CertificateDefaultLogoOut(CamelModel):
    logo: str | None = None  # the Kanvas company default logo; None: the built-in Sagarsoft logo
