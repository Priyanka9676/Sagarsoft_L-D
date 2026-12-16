"""Users Excel download: a blank template (the headers, drop-downs fed by a hidden Lists sheet, no rows and no tenant
prefix)."""
from __future__ import annotations

import io

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

from app import models as m
from app.routers import users as users_router
from app.routers.users import router
from app.schemas.common import FileDownload
from app.services import user_excel

from .conftest import World as W


def _download(learner, user_id=W.learner_a):
    resp = users_router.export_users(learner(user_id))  # the route: service bytes wrapped in the response
    return resp, load_workbook(io.BytesIO(resp.body))


class TestTemplate:
    def test_one_visible_sheet_with_the_headers(self, learner):
        resp, wb = _download(learner)
        assert wb.sheetnames == ["Users", "Lists"]
        assert wb["Users"].sheet_state == "visible" and wb["Lists"].sheet_state == "hidden"
        assert [c.value for c in wb["Users"][1]] == [
            "Emp Type", "Group", "Emp ID", "Emp Name", "DOJ", "Band", "Grade", "Designation", "L1 Manager", "L2 Manager",
            "Client", "Total Experience", "Corporate Mail ID", "Department", "Location", "Gender", "Status"]
        assert resp.headers["content-disposition"] == 'attachment; filename="users_bulk_upload.xlsx"'
        assert resp.headers["cache-control"] == "private, no-store"
        assert resp.headers["x-content-type-options"] == "nosniff" and resp.media_type == users_router.XLSX_TYPE

    def test_service_returns_the_file_name_and_bytes(self, learner):
        file = user_excel.build_template(learner(W.learner_a))
        assert isinstance(file, FileDownload) and file.filename == "users_bulk_upload.xlsx"
        assert isinstance(file.content, bytes) and load_workbook(io.BytesIO(file.content)).sheetnames == ["Users", "Lists"]

    def test_header_row_is_bold_bordered_and_sized_to_its_text(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        for cell in ws[1]:
            assert cell.font.bold
            assert all(getattr(cell.border, side).style == "thin" for side in ("left", "right", "top", "bottom"))
            assert ws.column_dimensions[cell.column_letter].width == len(cell.value) + user_excel.WIDTH_PADDING
        assert not ws["A2"].font.bold and ws["A2"].border.left.style is None  # only the header row
        assert ws.auto_filter.ref is None  # no filter arrows on the header

    def test_no_existing_users_are_written_as_rows(self, learner):
        # acme has users (Ann, Bob) in the world fixture; none of them may show up
        _, wb = _download(learner)
        ws = wb["Users"]
        assert [c.value for row in ws.iter_rows(min_row=2) for c in row if c.value is not None] == []  # every cell is empty

    def test_employee_code_has_no_prefix_and_is_typed_freely(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        assert ws.max_row == 1  # only the header row: no pre-made rows
        assert ws.column_dimensions["C"].number_format == "@"  # no prefix in the column format either

    def test_the_columns_are_text_but_the_date_and_the_years(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        formats = {h: ws.column_dimensions[get_column_letter(i)].number_format for i, h in enumerate(user_excel.HEADERS, 1)}
        assert formats == {h: user_excel.NUMBER_FORMATS.get(h, "@") for h in user_excel.HEADERS}


def _rules(ws) -> dict:
    """{header: the data validation of its column}."""
    return {ws.cell(row=1, column=next(iter(r.sqref.ranges)).min_col).value: r for r in ws.data_validations.dataValidation}


class TestChecks:
    def test_a_listed_column_refuses_other_values(self, learner):
        _, wb = _download(learner)
        rules, lists = _rules(wb["Users"]), wb["Lists"]
        for head in ("Emp Type", "Group", "Department", "Gender", "Status"):
            assert (rules[head].type, rules[head].errorStyle, rules[head].showErrorMessage) == ("list", "stop", True), head
        columns = {c[0].value: [v.value for v in c[1:] if v.value] for c in lists.iter_cols()}
        assert columns["Emp Type"] == ["Permanent", "Contract", "Intern"] and columns["Group"] == ["Tech", "Support"]
        assert columns["Status"] == ["Active", "Inactive"]

    def test_the_typed_columns_are_checked(self, learner):
        _, wb = _download(learner)
        rules = _rules(wb["Users"])
        kinds = {head: rules[head].type for head in ("Emp ID", "Emp Name", "Corporate Mail ID", "DOJ", "Total Experience")}
        assert kinds == {"Emp ID": "custom", "Emp Name": "custom", "Corporate Mail ID": "custom", "DOJ": "date",
                         "Total Experience": "decimal"}
        assert all(rules[head].errorStyle == "stop" for head in kinds)
        assert (rules["Total Experience"].formula1, rules["Total Experience"].formula2) == ("0", "60")

    def test_excel_can_hold_every_formula(self, learner):
        _, wb = _download(learner)
        rules = wb["Users"].data_validations.dataValidation
        assert all(len(f) <= 255 for r in rules for f in (r.formula1, r.formula2) if f)  # Excel's limit
        assert all(len(r.error) <= 225 and len(r.errorTitle) <= 32 for r in rules)

    def test_an_empty_required_cell_is_marked(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        marked = {ws[f"{str(area.sqref).split(':')[0][0]}1"].value for area in ws.conditional_formatting}
        assert marked == {"Emp ID", "Emp Name", "Corporate Mail ID", "Status"}

    def test_group_band_and_grade_offer_only_what_the_designation_gives(self, learner, db):
        db.add_all([m.Band(id=1, name="Doer"), m.Grade(id=1, name="G2"),
                    m.JobTitle(name="Cloud Engineer", org="Tech", band_id=1, grade_id=1)])
        db.commit()
        _, wb = _download(learner)
        rules, lists = _rules(wb["Users"]), wb["Lists"]
        columns = {c[0].value: [v.value for v in c[1:] if v.value] for c in lists.iter_cols()}
        row = columns["Designation"].index("Cloud Engineer")
        assert [columns[f"{h} of Designation"][row] for h in ("Group", "Band", "Grade")] == ["Tech", "Doer", "G2"]
        for head in ("Group", "Band", "Grade"):
            assert rules[head].formula1.startswith('IF($H2="",') and "MATCH($H2," in rules[head].formula1


class TestRoute:
    def test_export_is_declared_before_the_user_id_route(self):
        paths = [r.path for r in router.routes]
        assert paths.index("/users/export") < paths.index("/users/{user_id}")

    def test_export_requires_user_manage(self):
        route = next(r for r in router.routes if r.path == "/users/export")
        assert [d.call.__qualname__ for d in route.dependant.dependencies if d.call is not None][0].startswith("require_privilege")
