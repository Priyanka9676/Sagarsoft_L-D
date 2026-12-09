"""Excel file for the bulk user upload (user.manage): the blank template to download (one Users sheet: the headers, then
empty text-formatted rows) and the reader of the filled file."""
from __future__ import annotations

import io
import zipfile

from fastapi import HTTPException, UploadFile

from ..core.exceptions import ExcelValidationException
from ..schemas.common import FileDownload
from ..core.security import AuthContext

USERS_SHEET = "Users"

HEADERS = (
    "Employee Name", "Employee Code", "EmailID", "Location", "Department", "Designation", "Gender", "Status",
)
WIDTH_PADDING = 6  # column width = header length + this, which leaves room around the bold header text
# the one error of a file whose headers are not the template's: it names the headers in the order they must appear
TEMPLATE_MISMATCH = f"Template mismatch in excel import. The first row must be these headers, in this order: {', '.join(HEADERS)}"
MAX_FILE_MB = 5  # the only limit of one upload: there is no limit on the number of rows
MAX_UNZIPPED_BYTES = 100 * 1024 * 1024  # an .xlsx is a zip: refuse one that expands into something huge


def _put(ws, row: int, col: int, value):
    """Strings are stored as text, so a value starting with '=' can never become a formula."""
    cell = ws.cell(row=row, column=col, value=value)
    if isinstance(value, str):
        cell.data_type = "s"
    return cell


def _openpyxl():
    try:
        import openpyxl
    except ImportError:
        raise HTTPException(503, "XLSX export engine (openpyxl) is not installed")
    return openpyxl


def build_template(ctx: AuthContext) -> FileDownload:
    """The blank template for the caller's tenant: the file name and the xlsx bytes."""
    openpyxl = _openpyxl()
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = USERS_SHEET

    # Sagarsoft navy, the same header colour the report and audit-log exports use.
    fill, side = PatternFill("solid", fgColor="1B2039"), Side(style="thin", color="000000")
    for col, head in enumerate(HEADERS, start=1):
        c = _put(ws, 1, col, head)
        c.font, c.fill, c.alignment = Font(bold=True, color="FFFFFF"), fill, Alignment(horizontal="left")
        c.border = Border(left=side, right=side, top=side, bottom=side)
        column = ws.column_dimensions[get_column_letter(col)]
        column.width = len(head) + WIDTH_PADDING
        column.number_format = "@"  # whole column as text, so what is typed stays as typed (00123 keeps its zeros), for any row

    ws.freeze_panes = "A2"
    out = io.BytesIO()
    wb.save(out)
    return FileDownload(filename="users_bulk_upload.xlsx", content=out.getvalue())


def _unreadable() -> ExcelValidationException:
    return ExcelValidationException(["The file is not a valid .xlsx workbook."])


def read_rows(upload: UploadFile) -> list[tuple[int, tuple]]:
    """The filled-in rows of an uploaded template as (Excel row number, cell values in HEADERS order). Rows with no value
    at all are left out. Raises ExcelValidationException when the file as a whole cannot be used."""
    max_bytes = MAX_FILE_MB * 1024 * 1024
    if not (upload.filename or "").lower().endswith(".xlsx"):
        raise ExcelValidationException(["Upload the Excel template as an .xlsx file."])
    data = upload.file.read(max_bytes + 1)
    if not data:
        raise ExcelValidationException(["The file is empty."])
    if len(data) > max_bytes:
        raise ExcelValidationException([f"The file is larger than {MAX_FILE_MB} MB."])
    if not data.startswith(b"PK\x03\x04"):
        raise _unreadable()
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED_BYTES:
                raise ExcelValidationException(["The file is too large once unpacked."])
    except zipfile.BadZipFile:
        raise _unreadable()

    try:
        wb = _openpyxl().load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception:
        raise _unreadable()
    width = len(HEADERS)
    try:
        ws = wb.worksheets[0]
        ws.reset_dimensions()  # a read-only sheet trusts the stored size, which tools often get wrong
        rows = ws.iter_rows(values_only=True)
        header = next(rows, None) or ()
        found = [str(c).strip() if c is not None else "" for c in header]
        while found and found[-1] == "":
            found.pop()  # empty cells after the last header are not columns
        if [f.lower() for f in found] != [h.lower() for h in HEADERS]:  # same headers, same order, nothing extra
            raise ExcelValidationException([TEMPLATE_MISMATCH], TEMPLATE_MISMATCH)  # the only message: nothing else is listed
        filled: list[tuple[int, tuple]] = []
        for number, cells in enumerate(rows, start=2):
            cells = tuple(cells[:width]) + (None,) * (width - len(cells))
            if all(c is None or str(c).strip() == "" for c in cells):
                continue
            filled.append((number, cells))
    except ExcelValidationException:
        raise
    except Exception:
        raise _unreadable()
    finally:
        wb.close()
    if not filled:
        raise ExcelValidationException(["The file has no rows to import."])
    return filled
