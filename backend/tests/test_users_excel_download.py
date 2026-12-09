"""Users Excel download: a blank template (headers + text-formatted columns, nothing from the DB), no dropdowns, no
hidden sheet and no tenant prefix."""
from __future__ import annotations

import io

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter

from app.routers import users as users_router
from app.routers.users import router
from app.schemas.common import FileDownload
from app.services import user_excel

from .conftest import World as W


def _download(learner, user_id=W.learner_a):
    resp = users_router.export_users(learner(user_id))  # the route: service bytes wrapped in the response
    return resp, load_workbook(io.BytesIO(resp.body))


class TestTemplate:
    def test_one_visible_sheet_with_the_eight_headers(self, learner):
        resp, wb = _download(learner)
        assert wb.sheetnames == ["Users"] and wb["Users"].sheet_state == "visible"  # no hidden sheet
        assert [c.value for c in wb["Users"][1]] == [
            "Employee Name", "Employee Code", "EmailID", "Location", "Department", "Designation", "Gender", "Status"]
        assert resp.headers["content-disposition"] == 'attachment; filename="users_bulk_upload.xlsx"'
        assert resp.headers["cache-control"] == "private, no-store"
        assert resp.headers["x-content-type-options"] == "nosniff" and resp.media_type == users_router.XLSX_TYPE

    def test_service_returns_the_file_name_and_bytes(self, learner):
        file = user_excel.build_template(learner(W.learner_a))
        assert isinstance(file, FileDownload) and file.filename == "users_bulk_upload.xlsx"
        assert isinstance(file.content, bytes) and load_workbook(io.BytesIO(file.content)).sheetnames == ["Users"]

    def test_header_row_is_bold_bordered_and_sized_to_its_text(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        for cell in ws[1]:
            assert cell.font.bold
            assert all(getattr(cell.border, side).style == "thin" for side in ("left", "right", "top", "bottom"))
            assert ws.column_dimensions[cell.column_letter].width == len(cell.value) + user_excel.WIDTH_PADDING
        assert not ws["A2"].font.bold and ws["A2"].border.left.style is None  # only the header row
        assert ws.auto_filter.ref is None  # no filter arrows on the header

    def test_no_existing_users_are_written(self, learner):
        # acme has users (Ann, Bob) in the world fixture; none of them may show up
        _, wb = _download(learner)
        ws = wb["Users"]
        assert [c.value for row in ws.iter_rows(min_row=2) for c in row if c.value is not None] == []  # every cell is empty

    def test_employee_code_has_no_prefix_and_is_typed_freely(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        assert ws.max_row == 1  # only the header row: no pre-made rows
        assert ws.column_dimensions["B"].number_format == "@"  # no prefix in the column format either

    def test_the_file_name_is_the_same_for_every_tenant(self, learner):
        resp, wb = _download(learner, W.learner_c)  # a beta user
        assert resp.headers["content-disposition"] == 'attachment; filename="users_bulk_upload.xlsx"'
        assert wb["Users"]["B2"].value is None and wb["Users"].column_dimensions["B"].number_format == "@"

    def test_every_column_is_text_formatted(self, learner):
        _, wb = _download(learner)
        ws = wb["Users"]
        assert all(ws.column_dimensions[get_column_letter(i)].number_format == "@" for i in range(1, len(user_excel.HEADERS) + 1))


class TestRules:
    def test_no_excel_rules_at_all(self, learner):
        _, wb = _download(learner)
        assert wb["Users"].data_validations.dataValidation == []  # no dropdowns and no rules: the upload checks the values


class TestRoute:
    def test_export_is_declared_before_the_user_id_route(self):
        paths = [r.path for r in router.routes]
        assert paths.index("/users/export") < paths.index("/users/{user_id}")

    def test_export_requires_user_manage(self):
        route = next(r for r in router.routes if r.path == "/users/export")
        assert [d.call.__qualname__ for d in route.dependant.dependencies if d.call is not None][0].startswith("require_privilege")
