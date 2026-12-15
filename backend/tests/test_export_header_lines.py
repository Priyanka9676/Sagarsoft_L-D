"""The lines on top of the Excel exports: My Learning names the learner (and has no Batch column); the report exports say who
downloaded them."""
from __future__ import annotations

import io

from openpyxl import load_workbook

from app.services import learning, report_exports


def test_my_learning_export_names_the_learner_and_has_no_batch_column(learner, world):
    ctx = learner(world.learner_a)
    ws = load_workbook(io.BytesIO(learning.my_learning_export(ctx).body)).active
    col_a = [ws.cell(row=r, column=1).value for r in range(1, ws.max_row + 1)]

    assert col_a[2].startswith("User Name: ") and ctx.user.name in col_a[2]
    assert col_a[3].startswith("Role: ")
    assert col_a[4].startswith("Email: ")
    assert col_a[5].startswith("Code: ")
    header = [c.value for c in ws[col_a.index("Course") + 1]]
    assert "Batch" not in header and header[0] == "Course"


def test_my_learning_export_ends_with_the_figures_of_the_page_cards(learner, world):
    ctx = learner(world.learner_a)
    stats = learning.my_learning(ctx, None).stats
    ws = load_workbook(io.BytesIO(learning.my_learning_export(ctx).body)).active
    cells = {ws.cell(row=r, column=1).value: ws.cell(row=r, column=2).value for r in range(1, ws.max_row + 1)}

    assert [ws.cell(row=r, column=1).value for r in range(ws.max_row - 6, ws.max_row + 1)] == [
        "Summary", "Total", "Not Started", "In Progress", "Completed", "Expired", "Completion Rate"]
    assert (cells["Total"], cells["Not Started"], cells["In Progress"], cells["Completed"], cells["Expired"], cells["Completion Rate"]) == (
        stats.total, stats.not_started, stats.in_progress, stats.completed, stats.expired, stats.completion_pct)
    # the table's filter stops above them, so sorting or filtering it never moves the figures
    header_row = next(r for r in range(1, ws.max_row + 1) if ws.cell(row=r, column=1).value == "Course")
    last_course_row = ws.max_row - 8
    assert [t.ref for t in ws.tables.values()] == [f"A{header_row}:I{max(last_course_row, header_row + 1)}"]  # an Excel table: its buttons filter and sort


def test_report_titles_end_with_who_downloaded(learner, world):
    ctx = learner(world.learner_a)
    ctx.user.email = "ann@example.com"
    titles = report_exports.export_titles(ctx, "Some Report")
    assert titles[-2].startswith("Downloaded: ")
    assert titles[-1] == f"Downloaded By: {ctx.user.name} - ann@example.com"


def test_a_user_without_an_email_is_named_alone(learner, world):
    ctx = learner(world.learner_a)
    ctx.user.email = None
    assert report_exports.downloaded_by(ctx) == f"Downloaded By: {ctx.user.name}"
