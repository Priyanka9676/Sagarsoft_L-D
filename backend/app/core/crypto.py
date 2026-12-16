"""Encrypts the few secrets an administrator saves in the database (the mail password and API key). The key is derived
from KANVAS_LMS_JWT_SECRET: after that secret changes, the saved values read as empty and must be entered again."""
from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings


def _fernet() -> Fernet:
    digest = hashlib.sha256(b"stored-secret:" + get_settings().lms_jwt_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(value: str | None) -> str:
    """"" when there is nothing stored, or it was encrypted with another secret."""
    if not value:
        return ""
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:
        return ""
