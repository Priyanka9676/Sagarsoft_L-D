"""Users Excel upload: creates new employees and updates existing ones of the current tenant (a missing code or email can
be added, one already set never changes; never their role or password). All or nothing: if even one row has a problem the whole file is refused with the list of problems and
nothing is saved. Unusable files are refused too, and a fixed number of SQL statements runs whatever the number of rows."""
from __future__ import annotations

import asyncio
import io
import json

import pytest
from cryptography.fernet import Fernet
from openpyxl import Workbook
from sqlalchemy import event, func, select
from starlette.datastructures import UploadFile
from starlette.requests import Request

from app import models as m
from app.core.config import get_settings
from app import models as lm
from app.core.enums import Gender
from app.core.exceptions import ExcelValidationException
from app.routers.users import router
from app.core.security import verify_password
from app.services import user_excel, user_import
from app.main import excel_file_rejected

from .conftest import World as W

EMPLOYEE, ADMIN = 10, 11  # lms.roles ids seeded below
EVE, AL, BEA, ZED = 2003, 2004, 2010, 2011
OWN_NAMES = {"E1": "Eve Employee", "A1": "Al Admin"}
DEFAULT_PASSWORD = "kanvas-employee"
REFUSED = "The file has errors, so nothing was imported"


def _request() -> Request:
    return Request({"type": "http", "method": "POST", "path": "/", "headers": [], "client": ("127.0.0.1", 1), "query_string": b""})


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    st = get_settings()
    monkeypatch.setattr(st, "lms_pii_encryption_key", Fernet.generate_key().decode())
    monkeypatch.setattr(st, "lms_pii_hash_key", "h" * 32)
    monkeypatch.setattr(st, "bcrypt_rounds", 4)  # fast hashing in tests
    monkeypatch.setattr(user_import.repo, "lock_tenant_users", lambda *a, **k: None)  # SQLite has no advisory locks


@pytest.fixture()
def people(db, world):
    db.add_all([lm.Role(id=EMPLOYEE, code="employee", name="Employee"), lm.Role(id=ADMIN, code="admin", name="Admin")])

    def user(id_, name, role, tenant=W.acme, **kw):
        db.add(lm.LmsUser(id=id_, tenant_id=tenant, name=name, password_hash="original-hash", role_id=role, **kw))

    user(EVE, "Eve Employee", EMPLOYEE, email="eve@acme.io", employee_code="E1", gender="female", designation="Analyst",
         location="Pune", department="Finance")
    user(AL, "Al Admin", ADMIN, email="al@acme.io", employee_code="A1")
    user(BEA, "Bea Beta", EMPLOYEE, tenant=W.beta, email="bea@beta.io", employee_code="B1")
    user(ZED, "Zed Zeta", EMPLOYEE, tenant=W.beta, email="zed@beta.io", employee_code="ZZ9")
    db.commit()


def R(name, code, email, designation="Tester", department="QA", location="Pune", gender="male", status="Active"):
    """One template row: Employee Name, Employee Code, EmailID, Location, Department, Designation, Gender, Status."""
    return (name, code, email, location, department, designation, gender, status)


def B(code=None, email=None, status="Active"):
    """A row that only identifies an employee and sets the status; the name is the employee's own, since the name and the
    status are always required, and every other cell is blank."""
    return (OWN_NAMES.get(code, ""), code, email, "", "", "", "", status)


def _xlsx(rows, headers=user_excel.HEADERS) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(list(headers))
    for row in rows:
        ws.append(list(row))
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def _upload(data: bytes, filename="users.xlsx") -> UploadFile:
    return UploadFile(file=io.BytesIO(data), filename=filename)


def _import(learner, rows, **kw):
    return user_import.import_users(learner(W.learner_a), _request(), _upload(_xlsx(rows, **kw)))


def _rejected(learner, rows, db=None, **kw) -> ExcelValidationException:
    """Uploads `rows`, expects the whole file to be refused and, given `db`, that no user was added."""
    before = _count(db) if db is not None else None
    with pytest.raises(ExcelValidationException) as e:
        _import(learner, rows, **kw)
    if db is not None:
        assert _count(db) == before
    return e.value


def _user(db, *, code=None, email=None, id_=None, tenant=None):
    db.expire_all()
    q = select(lm.LmsUser)
    if tenant:
        q = q.where(lm.LmsUser.tenant_id == tenant)
    if code:
        q = q.where(lm.LmsUser.employee_code == code)
    if email:
        q = q.where(lm.LmsUser.email == email)
    if id_:
        q = q.where(lm.LmsUser.id == id_)
    return db.scalars(q).first()


def _count(db) -> int:
    db.expire_all()
    return db.scalar(select(func.count()).select_from(lm.LmsUser))


class TestCreate:
    def test_the_response_has_the_file_name_and_the_rows_processed(self, people, learner):
        rows = [R("Nina Newhire", "N1", "nina@acme.io"), R("Omar Only", "O1", "omar@acme.io")]
        out = user_import.import_users(learner(W.learner_a), _request(), _upload(_xlsx(rows), r"C:\Users\hr\new hires.xlsx"))
        assert (out.file_name, out.rows_processed) == ("new hires.xlsx", 2)  # no folder in the name
        assert out.rows_processed == out.created + out.updated + out.skipped

    def test_empty_rows_are_not_counted_as_processed(self, people, learner):
        out = _import(learner, [R("Nina Newhire", "N1", "nina@acme.io"), (None,) * 9])
        assert (out.rows_processed, out.created) == (1, 1)

    def test_new_employees_get_the_employee_role_and_the_default_password(self, people, learner, db):
        out = _import(learner, [
            R("Nina Newhire", "N1", "nina@acme.io", gender="Female"),
            R("Omar Only", None, "OMAR@acme.io"),
            R("Paul Pat", "P1", None, gender="OTHER", status="inactive"),
        ])
        assert (out.created, out.updated, out.skipped) == (3, 0, 0)
        nina, omar, paul = _user(db, code="N1"), _user(db, email="omar@acme.io"), _user(db, code="P1")
        assert nina.tenant_id == W.acme and nina.role_id == EMPLOYEE and nina.gender == Gender.FEMALE and nina.is_active
        assert nina.email == "nina@acme.io" and nina.email_enc and nina.email_hash  # stored the way create_user stores it
        assert omar.employee_code is None and paul.email is None and paul.email_enc is None
        assert paul.is_active is False and paul.gender == Gender.OTHER
        assert verify_password(DEFAULT_PASSWORD, nina.password_hash)
        assert nina.password_hash == omar.password_hash == paul.password_hash  # hashed once for the whole upload

    def test_the_employee_code_is_saved_exactly_as_typed_with_no_prefix(self, people, learner, db):
        out = _import(learner, [R("Num Ber", 1234.0, "n@acme.io"), R("Dash Ed", "EMP-007", "p@acme.io"), R("Low Er", "abc", "l@acme.io")])
        assert (out.created) == (3)
        assert _user(db, email="n@acme.io").employee_code == "1234"  # an Excel number reads as text
        assert _user(db, email="p@acme.io").employee_code == "EMP-007"
        assert _user(db, email="l@acme.io").employee_code == "abc"  # case is kept

    def test_codes_that_already_carry_a_prefix_still_match_existing_employees(self, people, learner, db):
        db.add(lm.LmsUser(id=3100, tenant_id=W.acme, name="Old Style", password_hash="x", role_id=EMPLOYEE,
                          employee_code="acme-OLD1", email="old@acme.io"))
        db.commit()
        out = _import(learner, [R("Old Style", "acme-OLD1", "old@acme.io", designation="Renamed")])
        assert (out.updated, out.created) == (1, 0)
        assert _user(db, id_=3100).designation == "Renamed"

    @pytest.mark.parametrize("bad", ["A B", "a@b", "x_y", "a.b", "é1", "1" * 61, "emp/1"])
    def test_a_code_may_only_hold_letters_digits_and_hyphens(self, people, learner, db, bad):
        e = _rejected(learner, [R("Bad Code", bad, "bc@acme.io")], db)
        assert e.errors == ["Row 2: Employee Code can contain letters, numbers and hyphens only (at most 60 characters)"]

    def test_a_code_must_be_unique_within_the_tenant_not_across_tenants(self, people, learner, db):
        out = _import(learner, [R("Copy Cat", "B1", "copy@acme.io"), R("Fresh One", "F1", "fresh@acme.io")])  # B1: a beta code
        assert (out.created, out.updated) == (2, 0)
        assert _user(db, code="B1", tenant=W.acme).email == "copy@acme.io"
        assert _user(db, id_=BEA).name == "Bea Beta"  # the beta user is untouched

    def test_each_row_needs_a_code_or_an_email_and_both_are_allowed(self, people, learner, db):
        out = _import(learner, [R("Code Only", "C1", None), R("Email Only", None, "e@acme.io"), R("Both Given", "C2", "c2@acme.io")])
        assert out.created == 3
        e = _rejected(learner, [R("Code Only", "C5", None), R("Neither One", None, None)], db)
        assert e.errors == ["Row 3: Enter an Employee Code or an EmailID"]
        assert _user(db, code="C5") is None


class TestUpdate:
    def test_updates_only_the_allowed_fields_of_the_users_own_tenant(self, people, learner, db):
        before_epoch = _user(db, id_=EVE).token_epoch
        out = _import(learner, [R("Eve Changed", "E1", "eve@acme.io", "Lead", "Ops", "Mumbai", "male", "Inactive")])
        assert (out.created, out.updated) == (0, 1)
        eve = _user(db, id_=EVE)
        assert (eve.name, eve.designation, eve.location, eve.department, eve.gender, eve.is_active) == (
            "Eve Changed", "Lead", "Mumbai", "Ops", Gender.MALE, False)
        assert (eve.employee_code, eve.email, eve.role_id) == ("E1", "eve@acme.io", EMPLOYEE)  # identity and role stay
        assert eve.password_hash == "original-hash"  # an existing user's password is never touched
        assert eve.token_epoch == before_epoch + 1  # deactivated: signed-in sessions end

    def test_matches_by_email_alone_or_code_alone(self, people, learner, db):
        out = _import(learner, [R("Eve Employee", None, "EVE@ACME.IO", designation="Boss"), R("Al Admin", "A1", None, designation="Chief")])
        assert out.updated == 2
        assert _user(db, id_=EVE).designation == "Boss" and _user(db, id_=AL).designation == "Chief"

    def test_blank_cells_leave_an_existing_user_unchanged(self, people, learner, db):
        out = _import(learner, [B("E1")])
        assert (out.updated, out.skipped) == (0, 1)
        eve = _user(db, id_=EVE)
        assert (eve.name, eve.designation, eve.location, eve.gender, eve.is_active) == ("Eve Employee", "Analyst", "Pune", Gender.FEMALE, True)

    def test_an_identical_row_is_counted_as_unchanged(self, people, learner, db):
        out = _import(learner, [R("Eve Employee", "E1", "eve@acme.io", "Analyst", "Finance", "Pune", "female", "Active")])
        assert (out.updated, out.skipped) == (0, 1)

    def test_code_and_email_that_do_not_match_the_existing_employee_refuse_the_file(self, people, learner, db):
        e = _rejected(learner, [
            R("Eve Employee", "E1", "other@acme.io", designation="Changed"),  # Eve's code, another email
            R("Eve Employee", "A1", "eve@acme.io"),  # Al's code, Eve's email
            R("Fine Person", "F1", "fine@acme.io"),
        ], db)
        assert e.errors == [
            "Row 2: Employee Code and email do not match the existing employee; they cannot be changed from Excel",
            "Row 3: Employee Code and email do not match the existing employee; they cannot be changed from Excel",
        ]
        assert _user(db, id_=EVE).email == "eve@acme.io" and _user(db, id_=EVE).designation == "Analyst"
        assert _user(db, code="F1") is None

    def test_the_same_employee_twice_in_a_file_refuses_it(self, people, learner, db):
        e = _rejected(learner, [R("Eve Employee", "E1", None, designation="First"), R("Eve Employee", None, "eve@acme.io", designation="Second")], db)
        assert e.errors == ["Row 3: This employee was already updated in row 2"]
        assert _user(db, id_=EVE).designation == "Analyst"  # not even the first row was applied


class TestResponse:
    def test_a_saved_upload_returns_the_file_name_and_the_counts(self, people, learner, db):
        out = _import(learner, [
            R("Nina Newhire", "N1", "nina@acme.io"),  # row 2
            R("Eve Changed", "E1", "eve@acme.io", designation="Lead"),  # row 3: an update
            (None,) * 9,  # row 4: an empty row is simply ignored
            B("A1"),  # row 5: nothing to change, so it is skipped
            R("Code Only", "C9", None),  # row 6
            R("Email Only", None, "only@acme.io"),  # row 7
        ])
        assert out.model_dump(by_alias=True) == {"fileName": "users.xlsx", "rowsProcessed": 5, "created": 3, "updated": 1, "skipped": 1}

    def test_nothing_created_or_changed_is_all_skipped(self, people, learner, db):
        out = _import(learner, [B("E1")])
        assert out.model_dump(by_alias=True) == {"fileName": "users.xlsx", "rowsProcessed": 1, "created": 0, "updated": 0, "skipped": 1}

    def test_a_file_with_any_problem_is_refused_with_the_messages_and_the_good_rows_are_not_saved(self, people, learner, db):
        e = _rejected(learner, [
            R("Good One", "G1", "g1@acme.io"),  # row 2: fine, but not saved
            R("Bad Name 1", "G2", "g2@acme.io"),  # row 3: a digit in the name
            (None,) * 9,  # row 4: empty
            R("Two Problems", "G_3", "not-an-email"),  # row 5: two problems
        ], db)
        assert e.message == REFUSED
        assert [x.split(":")[0] for x in e.errors] == ["Row 3", "Row 5", "Row 5"]  # one message per problem, in row order
        assert _user(db, code="G1") is None
        resp = asyncio.run(excel_file_rejected(None, e))
        assert resp.status_code == 422
        assert json.loads(resp.body) == {"detail": REFUSED, "errors": e.errors}

    def test_problems_found_with_the_database_are_all_reported_together(self, people, learner, db):
        e = _rejected(learner, [
            R("Good One", "G1", "g1@acme.io"),  # row 2
            R("Al Mixup", "A1", "eve@acme.io"),  # row 3: Al's code with Eve's email
            R("Al Admin", "A1", "wrong@acme.io"),  # row 4: Al's code with another email
            R("New Person", "N7", "n7@acme.io", status=""),  # row 5: a field a new employee needs
        ], db)
        assert [x.split(":")[0] for x in e.errors] == ["Row 3", "Row 4", "Row 5"]
        assert _user(db, code="G1") is None

    def test_format_problems_and_database_problems_are_reported_together(self, people, learner, db):
        e = _rejected(learner, [R("Bad Gender", "G1", "g1@acme.io", gender="robot"), R("Al Mixup", "A1", "eve@acme.io")], db)
        assert [x.split(":")[0] for x in e.errors] == ["Row 2", "Row 3"]  # the mismatch is found in the same go
        assert e.errors[1] == f"Row 3: {user_import.MISMATCH}"

    def test_the_json_uses_camel_case_names(self, people, learner, db):
        assert _import(learner, [R("Nina Newhire", "N1", "nina@acme.io")]).model_dump(by_alias=True)["created"] == 1


class TestDepartmentAndLocation:
    def test_columns_are_read_in_the_order_location_department_designation(self, people, learner, db):
        _import(learner, [("Col Order", "CO1", "co@acme.io", "Navi Mumbai", "Food 2 Go", "Head Chef", "female", "Active")])
        user = _user(db, code="CO1")
        assert (user.designation, user.department, user.location) == ("Head Chef", "Food 2 Go", "Navi Mumbai")

    @pytest.mark.parametrize("good", ["Pune", "Navi Mumbai", "Unit 5", "R and D 2", "ABC123", "Zürich", "Pune-City", "Sr-Engineer QA", "  Pune City  "])
    def test_letters_numbers_hyphens_and_single_spaces_are_allowed(self, people, learner, db, good):
        out = _import(learner, [R("Place Ok", "PL1", "pl@acme.io", department=good, location=good, designation=good)])
        assert (out.created) == (1)
        user = _user(db, code="PL1")
        assert (user.location, user.department, user.designation) == (good.strip(),) * 3  # spaces around the value are trimmed

    @pytest.mark.parametrize("bad", ["Pune  City", "Pune_City", "Pune,", "R&D", "Pune.", "Pune\tCity", "1 + 1", "Sr. Engineer (Lead)", "x" * 121])
    @pytest.mark.parametrize("field", ["department", "location", "designation"])
    def test_anything_else_refuses_the_file(self, people, learner, db, field, bad):
        e = _rejected(learner, [R("Place Bad", "PL2", "pl2@acme.io", **{field: bad})], db)
        assert e.errors == [f"Row 2: {field.capitalize()} can contain letters, numbers and hyphens only, with a single space between words (at most 120 characters)"]

    def test_a_blank_department_or_location_leaves_an_existing_value_alone(self, people, learner, db):
        out = _import(learner, [B("E1")])
        eve = _user(db, id_=EVE)
        assert (out.skipped, eve.department, eve.location) == (1, "Finance", "Pune")


class TestNoMobile:
    """Users have no mobile number in the Excel import: the template has no such column and a file that still has one is refused."""

    def test_the_template_has_no_mobile_column(self):
        assert "Mobile Number" not in user_excel.HEADERS

    def test_a_file_with_the_old_mobile_column_is_refused_as_a_template_mismatch(self, people, learner, db):
        headers = [*user_excel.HEADERS[:3], "Mobile Number", *user_excel.HEADERS[3:]]
        e = _rejected(learner, [R("Some One", "S1", "s1@acme.io")], db, headers=headers)
        assert e.message == user_excel.TEMPLATE_MISMATCH

    def test_an_existing_employees_stored_number_is_left_alone_by_an_import(self, people, learner, db):
        user = _user(db, id_=EVE)
        user.mobile_number = "9000000001"
        db.commit()
        out = _import(learner, [R("Eve Employee", "E1", "eve@acme.io", "Tester", "QA", "Pune", "male", "Active")])
        assert out.updated == 1 and _user(db, id_=EVE).mobile_number == "9000000001"


class TestOtherTenants:
    """Codes and emails are unique per tenant (the tenant comes from the host name at login), so another tenant holding
    the same value is not a clash: the row creates a user of THIS tenant and never touches the other one."""

    def test_a_code_or_email_owned_by_another_tenant_is_not_a_clash(self, people, learner, db):
        out = _import(learner, [
            R("Bea Copy", None, "bea@beta.io", designation="Mine"),  # the email of a beta user
            R("Zed Copy", "ZZ9", None, designation="Mine"),  # ZZ9 belongs to a beta user
            R("Good Person", "G1", "good@acme.io"),
        ])
        assert (out.created, out.updated) == (3, 0)
        assert _user(db, email="bea@beta.io", tenant=W.acme).designation == "Mine"
        assert _user(db, code="ZZ9", tenant=W.acme).tenant_id == W.acme
        assert _user(db, id_=BEA).designation is None and _user(db, id_=ZED).designation is None  # beta untouched

    def test_another_tenants_admin_or_billing_email_is_allowed(self, people, learner, db):
        beta = db.get(m.Tenant, W.beta)
        beta.lms_admin_email, beta.billing_email = "Admin@Beta-Corp.io", "bills@beta-corp.io"
        db.commit()
        out = _import(learner, [
            R("Sneha Admin", None, "admin@beta-corp.io"),
            R("Sneha Bills", None, "bills@beta-corp.io"),
        ])
        assert out.created == 2

    def test_a_code_and_email_of_other_tenants_users_together_are_allowed(self, people, learner, db):
        out = _import(learner, [R("Both Copied", "B1", "zed@beta.io")])
        assert out.created == 1
        assert _user(db, code="B1", tenant=W.acme).email == "zed@beta.io"

    def test_the_same_file_uploaded_for_the_other_tenant_updates_only_its_own_user(self, people, learner, db):
        db.add(lm.LmsUser(id=3200, tenant_id=W.acme, name="Acme Bea", password_hash="x", role_id=EMPLOYEE,
                          employee_code="B1", email="bea@beta.io"))
        db.commit()
        out = _import(learner, [R("Acme Bea", "B1", "bea@beta.io", designation="Renamed")])
        assert (out.created, out.updated) == (0, 1)
        assert _user(db, id_=3200).designation == "Renamed"
        assert _user(db, id_=BEA).designation is None

    def test_the_error_reaches_the_response_with_the_row_number(self, people, learner, db):
        e = _rejected(learner, [
            R("Suraj", None, None, location="Banglore"),  # row 2: neither a code nor an email, a format problem
            R("Shyam", None, "shyam@acme.io"),
            R("Mahesh Allvar", "A1", "eve@acme.io", status="InActive"),  # row 4: Al's code with Eve's email
        ], db)
        resp = asyncio.run(excel_file_rejected(None, e))
        assert resp.status_code == 422
        body = json.loads(resp.body)
        assert body["detail"] == REFUSED
        assert body["errors"] == ["Row 2: Enter an Employee Code or an EmailID", f"Row 4: {user_import.MISMATCH}"]

    def test_update_statements_carry_the_tenant(self, people, db):
        # even if matching were wrong, the UPDATE itself only reaches the caller's tenant
        user_import.repo.update_many(db, W.acme, [{
            "b_id": BEA, "b_name": "X", "b_designation": "X", "b_location": "X", "b_department": "X", "b_gender": None,
            "b_is_active": True, "b_employee_code": "HACK", "b_email": "hack@x.io", "b_email_enc": None, "b_email_hash": None,
            "b_updated_by": 1, "b_modified_at": None,
        }])
        assert _user(db, id_=BEA).name == "Bea Beta" and _user(db, id_=BEA).employee_code == "B1"


class TestFillingTheMissingIdentifier:
    @pytest.fixture()
    def half_known(self, db, people):
        db.add_all([
            lm.LmsUser(id=3001, tenant_id=W.acme, name="Code Only", password_hash="x", role_id=EMPLOYEE, employee_code="CO1"),
            lm.LmsUser(id=3002, tenant_id=W.acme, name="Email Only", password_hash="x", role_id=EMPLOYEE, email="eo@acme.io"),
        ])
        db.commit()

    def test_an_email_can_be_added_to_a_user_who_only_had_a_code(self, half_known, learner, db):
        out = _import(learner, [R("Code Only", "CO1", "co1@Acme.io")])
        assert (out.created, out.updated) == (0, 1)
        u = _user(db, id_=3001)
        assert (u.employee_code, u.email) == ("CO1", "co1@acme.io")
        assert user_import.pii.decrypt_email(u.email_enc) == "co1@acme.io" and u.email_hash == user_import.pii.email_hash("co1@acme.io")

    def test_a_code_can_be_added_to_a_user_who_only_had_an_email(self, half_known, learner, db):
        out = _import(learner, [R("Email Only", "EO1", "eo@acme.io")])
        assert (out.created, out.updated) == (0, 1)
        u = _user(db, id_=3002)
        assert (u.employee_code, u.email) == ("EO1", "eo@acme.io")

    def test_the_same_values_again_change_nothing(self, half_known, learner):
        _import(learner, [R("Code Only", "CO1", "co1@acme.io")])
        out = _import(learner, [R("Code Only", "CO1", "co1@acme.io")])
        assert (out.updated, out.skipped) == (0, 1)

    def test_a_value_that_is_already_set_still_cannot_be_changed(self, half_known, learner, db):
        e = _rejected(learner, [R("Code Only", "CO1", "co1@acme.io"), R("Eve Employee", "E1", "other@acme.io"),
                                R("Email Only", "EO1", "eo@acme.io"), R("Email Only", "EO2", "eo@acme.io")], db)
        assert e.errors[0] == f"Row 3: {user_import.MISMATCH}"  # Eve already has another email
        assert "Row 5: EmailID 'eo@acme.io' is repeated" in e.errors[1]  # rows 4 and 5 both carry the same email
        assert _user(db, id_=3001).email is None  # nothing was saved

    def test_the_code_or_email_being_added_must_not_belong_to_someone_else(self, half_known, learner, db):
        e = _rejected(learner, [R("Code Only", "CO1", "eve@acme.io"), R("Email Only", "E1", "eo@acme.io")], db)  # Eve's email / code
        assert e.errors == [f"Row 2: {user_import.MISMATCH}", f"Row 3: {user_import.MISMATCH}"]

    def test_an_email_of_another_tenant_can_be_added(self, half_known, learner, db):
        out = _import(learner, [R("Code Only", "CO1", "bea@beta.io")])
        assert (out.created, out.updated) == (0, 1)
        assert _user(db, id_=3001).email == "bea@beta.io"
        assert _user(db, id_=BEA).email == "bea@beta.io"  # beta's own user keeps it


class TestNameIsRequired:
    @pytest.mark.parametrize("blank", ["", None, "   "])
    def test_an_empty_name_is_an_error_for_new_and_existing_employees(self, people, learner, db, blank):
        e = _rejected(learner, [R(blank, "N9", "n9@acme.io"), R(blank, "E1", "eve@acme.io")], db)  # new, then Eve
        assert e.errors == ["Row 2: Employee Name is required", "Row 3: Employee Name is required"]
        assert _user(db, id_=EVE).name == "Eve Employee"


class TestAllErrorsAreReported:
    def test_format_repeat_and_mismatch_problems_all_come_back_together(self, people, learner, db):
        e = _rejected(learner, [
            R("Bad Gender", "G1", "g1@acme.io", gender="robot"),  # row 2: format
            R("Bea Copy", None, "bea@beta.io", gender="robot"),  # row 3: format only (another tenant's email is no clash)
            R("Al Admin", "A1", "wrong@acme.io"),  # row 4: mismatch
            R("Dup One", "D1", "d1@acme.io"), R("Dup Two", "D1", "d2@acme.io"),  # rows 5, 6: repeat
            R("No Id", None, None),  # row 7
        ], db)
        assert [x.split(":")[0] for x in e.errors] == ["Row 2", "Row 3", "Row 4", "Row 6", "Row 7"]


class TestValidation:
    def test_every_problem_is_reported_with_its_excel_row_and_nothing_is_saved(self, people, learner, db):
        e = _rejected(learner, [
            R("Eve3 Digits", "X1", "x1@acme.io"),  # row 2
            R("Double  Space", "X2", "x2@acme.io"),  # row 3
            R("Bad Email", "X3", "not-an-email"),  # row 4
            R("Bad Code", "A_B", "x4@acme.io"),  # row 5
            R("Bad Gender", "X5", "x5@acme.io", gender="robot"),  # row 6
            R("Bad Status", "X6", "x6@acme.io", status="maybe"),  # row 7
            R("Good One", "OK1", "ok@acme.io"),  # row 8
            R(" Padded Name ", "OK2", "ok2@acme.io"),  # row 9: spaces around are trimmed
        ], db)
        assert e.message == REFUSED
        assert [x.split(":")[0] for x in e.errors] == [f"Row {n}" for n in range(2, 8)]
        assert "letters only" in e.errors[0] and "single space" in e.errors[1]
        assert "not a valid email" in e.errors[2] and "letters, numbers and hyphens only" in e.errors[3]
        assert "must be one of: male, female, other" in e.errors[4] and "Active or Inactive" in e.errors[5]
        assert _user(db, code="OK1") is None and _user(db, code="OK2") is None

    @pytest.mark.parametrize("blank", ["", None])
    def test_the_status_is_required_for_new_and_existing_employees(self, people, learner, db, blank):
        e = _rejected(learner, [R("New Person", "N7", "n7@acme.io", status=blank), R("Eve Employee", "E1", None, status=blank)], db)
        assert e.errors == ["Row 2: Status is required", "Row 3: Status is required"]

    def test_a_row_needs_a_name_a_status_and_a_code_or_an_email(self, people, learner, db):
        e = _rejected(learner, [R("", None, None, status="")], db)
        assert e.errors == ["Row 2: Employee Name is required", "Row 2: Enter an Employee Code or an EmailID", "Row 2: Status is required"]

    def test_location_department_designation_and_gender_may_be_empty_for_a_new_employee(self, people, learner, db):
        out = _import(learner, [R("New Person", "N7", "n7@acme.io", designation="", department="", location="", gender="")])
        assert (out.created) == (1)
        u = _user(db, code="N7")
        assert (u.designation, u.department, u.location, u.gender) == (None, None, None, None)

    def test_a_file_that_repeats_a_code_or_an_email_is_refused(self, people, learner, db):
        e = _rejected(learner, [
            R("First One", "D1", "d1@acme.io"),  # row 2
            R("Second One", "D1", "d2@acme.io"),  # row 3: same code
            R("Third One", "D3", "D1@ACME.io"),  # row 4: same email, other case
            R("Bad Gender", "D4", "d4@acme.io", gender="robot"),  # row 5: another problem, reported in the same go
            R("Fine Person", "D5", "d5@acme.io"),  # row 6
        ], db)
        assert e.message == REFUSED
        assert e.errors == [
            "Row 3: Employee Code 'D1' is repeated: it is already used in row 2",
            "Row 4: EmailID 'd1@acme.io' is repeated: it is already used in row 2",
            "Row 5: Gender must be one of: male, female, other",
        ]

    def test_a_row_repeating_both_values_gets_both_messages_and_blank_values_are_not_repeats(self, people, learner):
        e = _rejected(learner, [R("First One", "D1", "d1@acme.io"), R("Second One", "D1", "d1@acme.io"),
                                R("No Email", "D8", None), R("No Email Either", "D9", None)])
        assert [x.split(":")[0] for x in e.errors] == ["Row 3", "Row 3"]  # code and email, nothing about the blank emails

    def test_rows_without_any_value_are_skipped_but_row_numbers_stay(self, people, learner, db):
        e = _rejected(learner, [R("Row Two", "T2", "t2@acme.io"), (None,) * 9, R("Bad Row", "T4", "nope")], db)
        assert [x.split(":")[0] for x in e.errors] == ["Row 4"]
        assert _user(db, code="T2") is None


class TestRules:
    def _limit(self, db, room):
        active = db.scalar(select(func.count()).select_from(lm.LmsUser).where(lm.LmsUser.tenant_id == W.acme, lm.LmsUser.is_active.is_(True)))
        db.get(m.Tenant, W.acme).user_limit = active + room
        db.commit()

    def test_the_user_limit_refuses_a_file_with_too_many_new_active_users(self, people, learner, db):
        self._limit(db, 1)
        e = _rejected(learner, [R("First New", "L1", "l1@acme.io"), R("Second New", "L2", "l2@acme.io")], db)
        assert e.errors == ["The tenant's user limit is exceeded: the file has 1 user over the limit"]
        assert _user(db, code="L1") is None  # the row that did fit was not saved either

    def test_users_over_the_limit_are_one_error_not_one_per_row(self, people, learner, db):
        self._limit(db, 1)
        rows = [R(f"Person {n}", f"M{n}", f"m{n}@acme.io") for n in "ABCD"]
        e = _rejected(learner, rows, db)
        assert e.errors == ["The tenant's user limit is exceeded: the file has 3 users over the limit"]

    def test_the_user_limit_counts_only_active_users(self, people, learner, db):
        self._limit(db, 1)
        out = _import(learner, [R("First New", "L1", "l1@acme.io"), R("Third New", "L3", "l3@acme.io", status="Inactive")])
        assert (out.created) == (2)  # one active user fits; inactive users do not count

    def test_the_last_active_admin_cannot_be_deactivated(self, people, learner, db):
        e = _rejected(learner, [B("A1", status="Inactive")], db)
        assert e.errors == ["Row 2: The last active admin cannot be deactivated"]
        assert _user(db, id_=AL).is_active is True
        db.add(lm.LmsUser(id=3000, tenant_id=W.acme, name="Second Admin", password_hash="x", role_id=ADMIN, employee_code="A2"))
        db.commit()
        out = _import(learner, [B("A1", status="Inactive")])
        assert out.updated == 1 and _user(db, id_=AL).is_active is False

    def test_deactivating_revokes_the_users_refresh_tokens(self, people, learner, db):
        import uuid
        from datetime import datetime
        db.add(lm.RefreshToken(tenant_id=W.acme, user_id=EVE, family_id=uuid.uuid4(), token_hash="t" * 64,
                               expires_at=datetime(2030, 1, 1)))
        db.commit()
        _import(learner, [B("E1", status="Inactive")])
        db.expire_all()
        token = db.scalars(select(lm.RefreshToken)).one()
        assert token.revoked_at is not None and token.is_active is False

    def test_reactivating_counts_against_the_limit(self, people, learner, db):
        _user(db, id_=EVE).is_active = False
        db.commit()
        self._limit(db, 0)
        e = _rejected(learner, [B("E1", status="Active")], db)
        assert e.errors == ["The tenant's user limit is exceeded: the file has 1 user over the limit"]
        assert _user(db, id_=EVE).is_active is False


class TestFile:
    def test_a_file_that_is_not_the_template_is_refused_as_a_whole(self, people, learner, db):
        wrong = list(user_excel.HEADERS)
        wrong[1] = "EmployeeID"
        e = _rejected(learner, [R("Some One", "S1", "s1@acme.io")], db, headers=wrong)
        assert e.message == user_excel.TEMPLATE_MISMATCH
        assert e.errors == [user_excel.TEMPLATE_MISMATCH]  # the only error: no missing / unexpected column lists
        assert e.message.endswith(", ".join(user_excel.HEADERS))  # it names the headers in the order they must appear

    def test_headers_are_checked_for_order_and_for_extra_columns(self, people, learner, db):
        swapped = list(user_excel.HEADERS)
        swapped[5], swapped[6] = swapped[6], swapped[5]  # Designation before Department
        e = _rejected(learner, [R("Some One", "S1", "s1@acme.io")], db, headers=swapped)
        assert e.errors == [user_excel.TEMPLATE_MISMATCH]
        e = _rejected(learner, [R("Some One", "S1", "s1@acme.io")], db, headers=[*user_excel.HEADERS, "Notes"])
        assert e.errors == [user_excel.TEMPLATE_MISMATCH]
        e = _rejected(learner, [R("Some One", "S1", "s1@acme.io")], db, headers=user_excel.HEADERS[:-1])  # no Status column
        assert e.errors == [user_excel.TEMPLATE_MISMATCH]

    def test_header_case_and_surrounding_spaces_do_not_matter(self, people, learner):
        loose = [f"  {h.upper()} " for h in user_excel.HEADERS]
        assert _import(learner, [R("Some One", "S1", "s1@acme.io")], headers=loose).created == 1

    @pytest.mark.parametrize("data,name,expected", [
        (b"hello", "users.xlsx", "not a valid .xlsx"),
        (b"PK\x03\x04 not really a zip", "users.xlsx", "not a valid .xlsx"),
        (b"", "users.xlsx", "empty"),
        (b"anything", "users.csv", "an .xlsx file"),
        (b"PK\x03\x04", "users.zip", "an .xlsx file"),  # a zipped file is refused: only the Excel file itself
    ])
    def test_unusable_files(self, people, learner, data, name, expected):
        with pytest.raises(ExcelValidationException) as e:
            user_import.import_users(learner(W.learner_a), _request(), _upload(data, name))
        assert expected in e.value.errors[0]

    def test_a_file_without_rows_is_refused(self, people, learner):
        with pytest.raises(ExcelValidationException) as e:
            _import(learner, [])
        assert "no rows" in e.value.errors[0]

    def test_there_is_no_limit_on_the_number_of_rows(self, people, learner, db):
        """Only the file size (5 MB) is limited: any number of rows is fine."""
        rows = [R("Many Rows", f"X{i}", f"x{i}@acme.io") for i in range(1200)]
        before = _count(db)
        out = _import(learner, rows)
        assert out.created == 1200
        assert _count(db) == before + 1200

    def test_a_file_over_the_size_limit_is_refused(self, people, learner, monkeypatch):
        monkeypatch.setattr(user_excel, "MAX_FILE_MB", 0)  # any file is now over the limit
        with pytest.raises(ExcelValidationException) as e:
            _import(learner, [R("A One", "R1", "r1@acme.io")])
        assert "larger than" in e.value.errors[0]

    def test_the_file_error_response_lists_the_messages(self):
        resp = asyncio.run(excel_file_rejected(None, ExcelValidationException(["one", "two"])))
        assert resp.status_code == 422
        assert json.loads(resp.body) == {"detail": "Excel validation failed", "errors": ["one", "two"]}


class TestStatements:
    def test_the_number_of_sql_statements_does_not_depend_on_the_number_of_rows(self, people, learner, db, engine):
        db.add_all([
            lm.LmsUser(id=4000 + i, tenant_id=W.acme, name=f"Existing {chr(65 + i % 26)}", password_hash="x", role_id=EMPLOYEE,
                       employee_code=f"U{i}", email=f"u{i}@acme.io")
            for i in range(30)
        ])
        db.commit()
        statements: list[str] = []
        event.listen(engine, "before_cursor_execute", lambda conn, cur, stmt, *a: statements.append(stmt))

        def run(updated: int, created: int, tag: str) -> list[str]:
            rows = [R(f"Existing {chr(65 + i % 26)}", f"U{i}", None, designation=f"{tag} Role") for i in range(updated)]
            rows += [R(f"Fresh {chr(65 + i % 26)}", f"{tag}{i}", f"{tag.lower()}{i}@acme.io") for i in range(created)]
            statements.clear()
            out = _import(learner, rows)
            assert (out.created, out.updated) == (created, updated)
            return list(statements)

        small, large = run(3, 5, "Aa"), run(30, 50, "Bb")
        assert len(small) == len(large), f"{len(small)} statements for 8 rows but {len(large)} for 80"
        assert len(small) < 25


class TestRoute:
    def test_import_is_declared_before_the_user_id_routes(self):
        paths = [r.path for r in router.routes]
        assert paths.index("/users/import") < paths.index("/users/{user_id}")

    def test_import_requires_user_manage(self):
        route = next(r for r in router.routes if r.path == "/users/import")
        assert [d.call.__qualname__ for d in route.dependant.dependencies if d.call is not None][-1].startswith("require_privilege")


class TestListOrder:
    def test_the_users_list_is_newest_first_by_creation_then_modification_time(self, people, db):
        from datetime import datetime
        from app.repositories import users as repo
        stamps = {EVE: (datetime(2026, 1, 1), datetime(2026, 3, 1)), AL: (datetime(2026, 2, 1), datetime(2026, 2, 1))}
        for uid, (created, modified) in stamps.items():
            u = db.get(lm.LmsUser, uid)
            u.created_at, u.modified_at = created, modified
        db.add(lm.LmsUser(id=3500, tenant_id=W.acme, name="Same Day", password_hash="x", role_id=EMPLOYEE,
                          created_at=datetime(2026, 2, 1), modified_at=datetime(2026, 2, 9)))
        db.commit()
        rows, total = repo.list_with_roles(db, W.acme, q=None, role_code=None, is_active=None, department=None, location=None,
                                           limit=50, offset=0)
        mine = [u.id for u, _ in rows if u.id in (3500, AL, EVE)]  # the world fixture has other, newer, users too
        assert mine == [3500, AL, EVE]  # Feb (modified 9th), Feb (modified 1st), then Jan
        assert total == len(rows)

    def test_the_order_holds_across_pages_with_no_repeats_or_gaps(self, people, db):
        from datetime import datetime
        from app.repositories import users as repo
        for i in range(7):  # same creation time on purpose: the ties are broken by modification time, then id
            db.add(lm.LmsUser(id=3600 + i, tenant_id=W.acme, name=f"Paged {i}", password_hash="x", role_id=EMPLOYEE,
                              created_at=datetime(2026, 5, 1), modified_at=datetime(2026, 5, 1, 0, i % 3)))
        db.commit()
        args = dict(q=None, role_code=None, is_active=None, department=None, location=None)
        everyone, total = repo.list_with_roles(db, W.acme, **args, limit=500, offset=0)
        ids = [u.id for u, _ in everyone]
        paged_ids, offset = [], 0
        while True:
            page, page_total = repo.list_with_roles(db, W.acme, **args, limit=3, offset=offset)
            assert page_total == total  # the total never depends on the page
            if not page:
                break
            paged_ids += [u.id for u, _ in page]
            offset += 3
        assert paged_ids == ids and len(set(paged_ids)) == total
