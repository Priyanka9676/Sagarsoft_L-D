"""Report use cases on top of services/reports.py: paged views, CSV/XLSX export (audited) and training reminders."""
from __future__ import annotations

import csv
import io
import re

from fastapi import BackgroundTasks, HTTPException, Request, Response

from ..core.constants import EXPORT_COMPANY_NAME
from ..core.utils import fmt_datetime, to_local, utcnow, csv_cell
from ..repositories import reminders as reminder_repo, reports as report_repo
from ..schemas.common import DateRange, PageParams, paged
from ..schemas.reports import ReminderIn, ReminderOut
from ..core.security import AuthContext
from . import audience, audit, reports as rs
from .batch_filter import batch_filter_id
from ..notifications.services import events as notification_events

COMPLETION_COLUMNS = [
    ("Employee", "employeeName"), ("Email", "email"), ("Org", "org"), ("Band", "band"), ("Grade", "grade"), ("Department", "department"),
    ("Course", "courseName"), ("Category", "category"), ("Status", "statusLabel"), ("Progress %", "progressPct"),
    ("Quiz Score %", "score"), ("Enrolled At", "enrolledAt"), ("Completed At", "completedAt"),
    ("Certificate Number", "certificateNumber"),
]
GROUP_COLUMNS = [
    ("UNIT/Location", "location"), ("Employees", "employees"), ("E-learning sessions", "elearningSessions"),
    ("Participants", "participants"), ("Total Training Hours", "totalTrainingHours"), ("Male", "male"), ("Female", "female"),
    ("Pending Participants", "pendingParticipants"),
]
CATEGORY_COLUMNS = [
    ("Training Category", "category"), ("E-Learning Sessions", "elearningSessions"), ("Participants", "participants"),
    ("Total Hours", "totalHours"), ("Hours/Employee", "hoursPerEmployee"), ("Pending Participants", "pendingParticipants"),
]


# ------------------------------------------------------------------------------------------- file output
def render_grid(
    fmt: str, filename: str, grid: list[list], *, header_rows=(), bold_rows=(), widths=None, title=False, table=False, footer=(),
) -> Response:
    """`grid` is a list of rows of cell values. `header_rows` get the brand-purple header style, `bold_rows` are bold and
    `title` makes the first cell the large report title. `table` says everything under the one header row is that table, so
    it is laid out like the platform's Audit Logs export: borders, striped rows, headings kept in view, filter arrows.
    `footer` rows come after the table, past one blank row, and stay out of its borders and filter (a sort or filter of the
    table must not move them); their first cell is bold, like a label.
    Numbers stay numbers; text is formula-injection safe."""
    def clean(row):
        return [c if isinstance(c, (int, float)) and not isinstance(c, bool) else csv_cell(c) for c in row]

    data = [clean(row) for row in grid]
    table_end = len(data)
    if footer:
        data += [[], *[clean(row) for row in footer]]
    disposition = {
        "Content-Disposition": f'attachment; filename="{filename}.{fmt}"', "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    }
    if fmt == "csv":
        buf = io.StringIO()
        csv.writer(buf).writerows(data)
        return Response(buf.getvalue(), media_type="text/csv; charset=utf-8", headers=disposition)
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter
    except ImportError:
        raise HTTPException(503, "XLSX export engine (openpyxl) is not installed")
    wb = Workbook()
    ws = wb.active
    for row in data:
        ws.append(row)
    fill = PatternFill("solid", fgColor="1B2039")
    thin = Side(style="thin", color="D8D9DD")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for r in header_rows:
        for c in ws[r + 1]:
            c.font, c.fill, c.border = Font(bold=True, color="FFFFFF"), fill, border
            c.alignment = Alignment(horizontal="left", vertical="center")
        ws.row_dimensions[r + 1].height = 22
    if table:
        head = header_rows[0] + 1
        stripe = PatternFill("solid", fgColor="FBFAFF")
        cols = len(data[head - 1])
        for offset, r in enumerate(range(head + 1, table_end + 1)):
            for col in range(1, cols + 1):
                c = ws.cell(row=r, column=col)
                c.border = border
                if offset % 2:
                    c.fill = stripe
        ws.freeze_panes = ws.cell(row=head + 1, column=1)
        last = max(table_end, head + 1)
        ref = f"A{head}:{get_column_letter(cols)}{last}"
        names = [str(v) for v in data[head - 1]]
        if table_end > head and all(names) and len(set(n.lower() for n in names)) == len(names):
            # A real Excel table: its filter and sort buttons work in desktop Excel and in Excel for the web (a plain filter
            # over a range is not always honoured there). No table style: the borders and stripes above stay.
            from openpyxl.worksheet.table import Table, TableStyleInfo
            grid_table = Table(displayName="ReportTable", ref=ref)
            grid_table.tableStyleInfo = TableStyleInfo(name=None, showRowStripes=False)
            ws.add_table(grid_table)
        else:  # no rows, or headings a table cannot have (empty, repeated): the plain filter
            ws.auto_filter.ref = ref
    for r in bold_rows:
        for c in ws[r + 1]:
            c.font = Font(bold=True)
    for r in range(table_end + 2, len(data) + 1):  # the footer's labels (the blank row before it is table_end + 1)
        ws.cell(row=r, column=1).font = Font(bold=True)
    if title and grid:
        ws["A1"].font = Font(bold=True, size=14, color="1B2039")
        ws.row_dimensions[1].height = 24
        ws["A2"].font = Font(bold=True, size=12, color="15171D")
        for r in range(3, min(header_rows, default=2) + 1):  # the lines under the report name: period, download time
            ws.cell(row=r, column=1).font = Font(size=10, color="707380")
    # Columns fit their text (within reason) unless the report set its own widths; a title line does not stretch its column.
    first = min(header_rows) if header_rows else 0
    fitted = [max((len(str(row[i])) for row in data[first:] if i < len(row)), default=0) for i in range(max(map(len, data), default=0))]
    for i, length in enumerate(fitted, start=1):
        ws.column_dimensions[get_column_letter(i)].width = widths[i - 1] if widths and i <= len(widths) else min(max(length + 4, 12), 48)
    out = io.BytesIO()
    wb.save(out)
    return Response(
        out.getvalue(), headers=disposition,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


def report_table(
    fmt: str, filename: str, columns: list[tuple[str, str]], rows: list[dict], *, titles: list[str] | None = None,
    widths=None, bold_last=False,
) -> Response:
    """A report table, optionally under title lines (company, report name, period)."""
    head = [[t] for t in (titles or [])] + ([[]] if titles else [])
    grid = head + [[h for h, _ in columns]] + [[r.get(k) for _, k in columns] for r in rows]
    header = len(head)
    last = [len(grid) - 1] if bold_last and rows else []
    return render_grid(fmt, filename, grid, header_rows=[header], bold_rows=last, widths=widths, title=bool(titles), table=True)


def period_line(rng: DateRange) -> str:
    if rng.date_from or rng.date_to:
        start = f"{rng.date_from:%d %b %Y}" if rng.date_from else "start"
        end = f"{rng.date_to:%d %b %Y}" if rng.date_to else "today"
        return f"Period: {start} to {end}"
    return "Period: all time"


def downloaded_by(ctx: AuthContext) -> str:
    """Who ran the export, as "name - email" (just the name for a user without an email)."""
    u = ctx.user
    return f"Downloaded By: {u.name} - {u.email}" if u.email else f"Downloaded By: {u.name}"


def export_titles(ctx: AuthContext, report: str, *lines: str) -> list[str]:
    """The lines on top of every export: the company's full name, report, anything specific to it, when it was downloaded and by whom."""
    return [EXPORT_COMPANY_NAME, report, *lines, f"Downloaded: {fmt_datetime(utcnow())}", downloaded_by(ctx)]


def export_filename(report: str, rng: DateRange | None = None) -> str:
    """Report name, start date, end date, download time (in that order; an open end says so, no filter says All_Dates).
    Only the name's safe characters, and no colon in the time: both must be valid in a file name on every system."""
    if rng is None or not (rng.date_from or rng.date_to):
        dates = ["All_Dates"] if rng is not None else []
    else:
        dates = [f"{rng.date_from:%Y-%m-%d}" if rng.date_from else "Start", f"{rng.date_to:%Y-%m-%d}" if rng.date_to else "Today"]
    return "_".join([_safe_name(report), *dates, f"{to_local(utcnow()):%Y-%m-%d_%H-%M}"])


def audit_export(ctx: AuthContext, request: Request, name: str, rows: int, **details) -> None:
    """Records who exported which report and how many rows; `details` adds what the export was about (e.g. the employee)."""
    audit.record(
        ctx.db, request, action="report_exported", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="report", entity_id=name, details={"rows": rows, **details},
    )
    ctx.db.commit()


def _safe_name(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", text).strip("_")[:80].rstrip("_") or "report"


# ------------------------------------------------------------------------------------------- completion
def _values(raw: str | None) -> list[str]:
    """A comma-separated filter as a list; blank parts and repeats dropped."""
    return list(dict.fromkeys(v.strip() for v in (raw or "").split(",") if v.strip()))


def _course_ids(raw: str | None) -> list[int]:
    values = _values(raw)
    if not all(v.isascii() and v.isdigit() and len(v) <= 9 for v in values):
        raise HTTPException(422, "courseId must be a number")
    return [int(v) for v in values]


def _completion_filters(ctx: AuthContext, filters: dict) -> dict:
    """The router passes the lists as typed; they are split and validated here, in the service layer. Org, band and
    grade become the job titles that sit there."""
    return {
        "q": filters.get("q"), "status": filters.get("status"),
        "course_ids": _course_ids(filters.get("course_id")),
        "batch_ids": [batch_filter_id(v) for v in _values(filters.get("batch_id"))],
        "departments": _values(filters.get("department")),
        "designations": audience.designations_for(
            ctx.db, None, filters.get("band"), filters.get("grade"), filters.get("org"),
        ),
        "team": ctx.team_of,
    }


def completion(ctx: AuthContext, rng: DateRange, filters: dict, p: PageParams) -> dict:
    items, total, summary = rs.completion_report(
        ctx.db, rng, offset=p.offset, limit=p.page_size,
        **_completion_filters(ctx, filters),
    )
    return {**paged(items, total, p), "summary": summary}


def completion_filters(ctx: AuthContext) -> dict:
    return rs.completion_filter_options(ctx.db, ctx.team_of)


def completion_export(ctx: AuthContext, request: Request, fmt: str, rng: DateRange, filters: dict) -> Response:
    items, _, _ = rs.completion_report(
        ctx.db, rng, offset=None, limit=rs.EXPORT_ROW_CAP,
        **_completion_filters(ctx, filters),
    )
    audit_export(ctx, request, "completion", len(items))
    report = "Learning Progress Report"
    titles = export_titles(ctx, report, period_line(rng))
    return report_table(
        fmt, export_filename(report, rng), COMPLETION_COLUMNS, items, titles=titles, widths=[26, 30, 10, 10, 10, 18, 30, 16, 18, 12, 14, 22, 22, 24],
    )


def score_report(ctx: AuthContext, enrollment_id: int) -> dict:
    out = rs.score_report(ctx.db, enrollment_id, ctx.team_of)
    if out is None:
        raise HTTPException(404, "Enrollment not found")
    return out


# ------------------------------------------------------------------------------------- group training
def _unpaged(rows: list[dict], totals: dict) -> dict:
    """Group and category reports list every row (a TOTAL row is the column sums), as the source LMS does."""
    return {"items": rows, "total": len(rows), "page": 1, "pageSize": max(len(rows), 1), "totals": totals}


def group_training(ctx: AuthContext, rng: DateRange) -> dict:
    return _unpaged(*rs.group_training_report(ctx.db, rng, ctx.team_of))


def group_training_export(ctx: AuthContext, request: Request, fmt: str, rng: DateRange) -> Response:
    rows, totals = rs.group_training_report(ctx.db, rng, ctx.team_of)
    audit_export(ctx, request, "group-training", len(rows))
    report = "Location-Wise Training"
    titles = export_titles(ctx, report, period_line(rng))
    return report_table(
        fmt, export_filename(report, rng), GROUP_COLUMNS, rows + [totals], titles=titles, bold_last=True,
        widths=[34, 14, 20, 14, 20, 10, 10, 20],
    )


# ------------------------------------------------------------------------------------------- category
def category_participation(ctx: AuthContext, rng: DateRange) -> dict:
    return _unpaged(*rs.category_report(ctx.db, rng, ctx.team_of))


def category_export(ctx: AuthContext, request: Request, fmt: str, rng: DateRange) -> Response:
    rows, totals = rs.category_report(ctx.db, rng, ctx.team_of)
    audit_export(ctx, request, "category-participation", len(rows))
    report = "Category-Wise Participation"
    titles = export_titles(ctx, report, period_line(rng))
    return report_table(
        fmt, export_filename(report, rng), CATEGORY_COLUMNS, rows + [totals], titles=titles, bold_last=True,
        widths=[34, 20, 14, 12, 16, 20],
    )


# ------------------------------------------------------------------------------- participation drill-down
def participation(ctx: AuthContext, dim: str, key: str | None, view: str, rng: DateRange, p: PageParams) -> dict:
    return {
        **rs.participation_report(ctx.db, dim, key, view, rng, offset=p.offset, limit=p.page_size, team=ctx.team_of),
        "page": p.page, "pageSize": p.page_size,
    }


# -------------------------------------------------------------------------------------------- feedback
def feedback(ctx: AuthContext, rng: DateRange, course_id: int | None) -> dict:
    return rs.feedback_report(ctx.db, rng, course_id, ctx.team_of)


def feedback_export(ctx: AuthContext, request: Request, fmt: str, rng: DateRange, course_id: int | None) -> Response:
    rep = rs.feedback_report(ctx.db, rng, course_id, ctx.team_of)
    blank = lambda v: "" if v is None else v  # noqa: E731
    scale = [s["label"] for s in rep["scale"]]
    report = "Training Feedback"
    titles = export_titles(ctx, report, f"Course:{rep['courseName']}", f"Responses: {rep['responseCount']}", period_line(rng))
    grid: list[list] = [*[[t] for t in titles], []]
    header_rows = [len(grid)]
    grid.append(["Statement", *scale, "Average"])
    for s in rep["statements"]:
        grid.append([s["text"], *(s["dist"][str(v["value"])] for v in rep["scale"]), blank(s["avg"])])
    grid += [
        [],
        ["Trainer score (avg of trainer statements)", blank(rep["trainerAvg"])],
        ["Content score (avg of content statements)", blank(rep["contentAvg"])],
        ["Overall statement average", blank(rep["combinedAvg"])],
        ["Overall rating average (1-5)", blank(rep["overallAvg"])],
        [],
    ]
    bold = [len(grid)]
    grid.append(["Overall Rating", "Count"])
    grid += [[r["label"], rep["overallDist"][r["code"]]] for r in rep["overallRatings"]]
    grid += [[]]
    bold += [len(grid), len(grid) + 1]
    grid.append(["Improvement comments"])
    grid.append(["Employee", "Department", "Location", "Submitted", "Overall", "What can be improved"])
    for c in rep["comments"]:
        grid.append([c["employeeName"], blank(c["department"]), blank(c["location"]), (c["submittedAt"] or "")[:16].replace("T", " "),
                     c["overallRating"], c["text"]])
    audit_export(ctx, request, "feedback", len(rep["statements"]))
    return render_grid(
        fmt, export_filename(f"{report} {rep['courseName']}", rng), grid, header_rows=header_rows, bold_rows=bold,
        widths=[46, 16, 16, 16, 16, 60], title=True,
    )


# ------------------------------------------------------------------------------------------ reminders
def send_reminders(ctx: AuthContext, request: Request, background: BackgroundTasks, body: ReminderIn) -> ReminderOut:
    """Queues a reminder for every learner with a pending (not completed, not expired) enrolment - in the
    course / batch scope, or in the scope of a group / category drill-down cell."""
    db = ctx.db
    today = utcnow().date()
    if body.dim is not None:
        pending = report_repo.pending_in_scope(db, body.dim, body.key, DateRange(body.date_from, body.date_to), ctx.team_of)
    else:
        pending = reminder_repo.pending_enrollments(
            db, course_id=body.course_id, batch_id=batch_filter_id(body.batch_id), team=ctx.team_of
        )
    # expired enrolments are not reminded
    due_now = [(eid, uid, cname, due, end) for eid, uid, _uname, cname, due, end in pending if end is None or end >= today]
    seen = len(due_now)
    notification_events.training_reminders(db, background, pending=due_now, actor_id=ctx.user_id)
    audit.record(
        db, request, action="reminders_queued", actor_user_id=ctx.user_id, actor_role=ctx.role_code,
        entity_type="report",
        details={"queued": seen, "courseId": body.course_id, "batchId": body.batch_id, "dim": body.dim, "key": body.key},
    )
    db.commit()
    return ReminderOut(queued=seen)
