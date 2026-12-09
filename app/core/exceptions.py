"""LMS errors that app/main.py turns into responses."""


class ExcelValidationException(Exception):
    """An uploaded Excel file was refused and nothing was saved: it cannot be used at all (wrong type or size, wrong
    headers, no rows) or it has rows with problems. `errors` are messages for the user, shown as they are."""

    def __init__(self, errors: list[str], message: str = "Excel validation failed"):
        super().__init__(message)
        self.message = message
        self.errors = errors
