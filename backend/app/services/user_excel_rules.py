"""The checks built into the bulk upload template, so wrong data is refused while it is typed: drop-downs on the listed
columns, rules on the typed ones, and a red fill on a required cell left empty. Excel does not check pasted values, so
the upload checks everything again."""
from __future__ import annotations

from ..core.utils import utcnow
from .names import CODE_MAX, DOJ_MIN_YEAR, EMAIL_MAX, EXPERIENCE_MAX, NAME_MAX, PLACE_MAX

LISTS_SHEET = "Lists"  # hidden: the choices of the drop-downs
LAST_ROW = 1048576  # the checks cover the whole column
CHECKED_ROWS = 5001  # up to here: the repeated Emp ID / mail check and the red fill (formulas that look at many cells)

OPEN_LISTS = ("Client", "Location")  # a new value is allowed here, so the drop-down only warns
FOLLOWS_DESIGNATION = ("Group", "Band", "Grade")  # once a designation is picked, only its own one is offered
HINTS = {"DOJ": "Date of joining, dd-mm-yyyy", "Total Experience": "In years, for example 4.5"}
_CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-"
_NOT_IN_NAMES = "0123456789.,;:_-()[]{}@#&/+*=!?"  # any letter is fine, accented ones included


def _put(ws, row: int, col: int, value) -> None:
    """Stored as text, so a value starting with '=' can never become a formula."""
    cell = ws.cell(row=row, column=col, value=value)
    if isinstance(value, str):
        cell.data_type = "s"


def _write_lists(wb, choices: dict[str, list[str]], chart: dict[str, tuple[str, str, str]]) -> dict[str, str]:
    """The hidden sheet: one column per drop-down, then the group, band and grade of each designation, row by row beside
    the designations. Returns {name of the column: its letter}."""
    from openpyxl.utils import get_column_letter

    lists = wb.create_sheet(LISTS_SHEET)
    lists.sheet_state = "hidden"
    columns = {head: values for head, values in choices.items() if values}
    designations = columns.get("Designation", [])
    if designations:
        for index, head in enumerate(FOLLOWS_DESIGNATION):
            columns[f"{head} of Designation"] = [chart[name][index] for name in designations]
    letters = {}
    for col, (name, values) in enumerate(columns.items(), start=1):
        letters[name] = get_column_letter(col)
        _put(lists, 1, col, name)
        for row, value in enumerate(values, start=2):
            _put(lists, row, col, value)
    return letters


def _refusing(rule, head: str, message: str, style: str = "stop"):
    rule.errorStyle, rule.showErrorMessage = style, True
    rule.errorTitle, rule.error = head, message
    if head in HINTS:
        rule.showInputMessage, rule.promptTitle, rule.prompt = True, head, HINTS[head]
    return rule


def _list_rule(head: str, choices: dict, letters: dict, column: dict):
    from openpyxl.worksheet.datavalidation import DataValidation

    source = f"{LISTS_SHEET}!${letters[head]}$2:${letters[head]}${len(choices[head]) + 1}"
    if head in FOLLOWS_DESIGNATION and "Designation" in letters:
        designation = f"${column['Designation']}2"
        titles = f"{LISTS_SHEET}!${letters['Designation']}$2:${letters['Designation']}${len(choices['Designation']) + 1}"
        own = f"OFFSET({LISTS_SHEET}!${letters[f'{head} of Designation']}$1,MATCH({designation},{titles},0),0)"
        source = f'IF({designation}="",{source},{own})'
    rule = DataValidation(type="list", formula1=source, allow_blank=True)
    if head in OPEN_LISTS:
        return _refusing(rule, head, f"This {head} is not in the list. Continue only if it is a new one.", "warning")
    return _refusing(rule, head, f"Pick the {head} from the drop-down. Other values are not allowed.")


def _typed_rule(head: str, cell: str, column: str):
    """The rule of a typed column; `cell` is its first data cell. None when the column takes any text."""
    from openpyxl.worksheet.datavalidation import DataValidation

    def custom(formula: str, message: str):
        return _refusing(DataValidation(type="custom", formula1=formula, allow_blank=True), head, message)

    once = f"SUMPRODUCT(--(${column}$2:${column}${CHECKED_ROWS}={cell}))<=1"
    if head == "Emp ID":
        each = f'MID({cell},ROW(INDIRECT("1:"&LEN({cell}))),1)'
        return custom(
            f'AND(LEN({cell})<={CODE_MAX},SUMPRODUCT(--ISNUMBER(FIND({each},"{_CODE_CHARS}")))=LEN({cell}),{once})',
            "Use letters, numbers and hyphens only. Each Emp ID can appear once.")
    if head == "Emp Name":
        each = f'MID("{_NOT_IN_NAMES}",ROW(INDIRECT("1:{len(_NOT_IN_NAMES)}")),1)'
        return custom(
            f"AND(LEN({cell})<={NAME_MAX},{cell}=TRIM({cell}),SUMPRODUCT(--ISNUMBER(FIND({each},{cell})))=0)",
            "Use letters only, with one space between words.")
    if head == "Corporate Mail ID":
        return custom(
            f'AND(LEN({cell})<={EMAIL_MAX},ISERROR(FIND(" ",{cell})),FIND("@",{cell})>1,'
            f'ISNUMBER(FIND(".",{cell},FIND("@",{cell})+2)),{once})',
            "Enter a mail address such as name@company.com. Each mail ID can appear once.")
    if head == "DOJ":
        last = utcnow().year + 1
        rule = DataValidation(type="date", operator="between", formula1=f"DATE({DOJ_MIN_YEAR},1,1)",
                              formula2=f"DATE({last},12,31)", allow_blank=True)
        return _refusing(rule, head, f"Enter a date as dd-mm-yyyy, between {DOJ_MIN_YEAR} and {last}.")
    if head == "Total Experience":
        rule = DataValidation(type="decimal", operator="between", formula1="0", formula2=str(EXPERIENCE_MAX), allow_blank=True)
        return _refusing(rule, head, f"Enter the years as a number from 0 to {EXPERIENCE_MAX}, for example 4.5.")
    if head in OPEN_LISTS:  # nothing to list yet
        rule = DataValidation(type="textLength", operator="lessThanOrEqual", formula1=str(PLACE_MAX), allow_blank=True)
        return _refusing(rule, head, f"{head} can have at most {PLACE_MAX} characters.")
    return None


def _mark_required(ws, column: dict[str, str], last_column: str) -> None:
    """Excel's checks do not run on an empty cell, so a required cell left empty in a row that has data is filled red."""
    from openpyxl.formatting.rule import FormulaRule
    from openpyxl.styles import PatternFill

    red = PatternFill("solid", bgColor="F8CBCB")
    started = f"COUNTA($A2:${last_column}2)>0"
    name, status, code, mail = (column[h] for h in ("Emp Name", "Status", "Emp ID", "Corporate Mail ID"))
    for letter, formula in (
        (name, f'AND({started},${name}2="")'),
        (status, f'AND({started},${status}2="")'),
        (code, f'AND({started},${code}2="",${mail}2="")'),
        (mail, f'AND({started},${code}2="",${mail}2="")'),
    ):
        ws.conditional_formatting.add(f"{letter}2:{letter}{CHECKED_ROWS}", FormulaRule(formula=[formula], fill=red))


def add_rules(wb, ws, headers: tuple[str, ...], choices: dict[str, list[str]], chart: dict[str, tuple[str, str, str]]) -> None:
    """`choices`: {header: its drop-down values}; `chart`: {designation: (group, band, grade)}."""
    from openpyxl.utils import get_column_letter

    column = {head: get_column_letter(i) for i, head in enumerate(headers, start=1)}
    letters = _write_lists(wb, choices, chart)
    for head, letter in column.items():
        rule = _list_rule(head, choices, letters, column) if head in letters else _typed_rule(head, f"{letter}2", letter)
        if rule is None:
            continue
        ws.add_data_validation(rule)
        rule.add(f"{letter}2:{letter}{LAST_ROW}")
    _mark_required(ws, column, column[headers[-1]])
