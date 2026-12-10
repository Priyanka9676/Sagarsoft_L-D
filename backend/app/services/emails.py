"""E-mail addresses are stored as plain, lower-cased text (users.email); this is the one place that normalises one."""


def normalize_email(email: str) -> str:
    return email.strip().lower()
