"""Email PII: Fernet-encrypted at rest (email_enc) plus an HMAC-SHA256 lookup hash (email_hash)."""
import hashlib
import hmac

from fastapi import HTTPException

from ..core.config import get_settings


def _fernet():
    key = get_settings().lms_pii_encryption_key
    if not key:
        return None
    try:
        from cryptography.fernet import Fernet
    except ImportError:  # pragma: no cover - dependency missing
        return None
    return Fernet(key.encode())


def normalize_email(email: str) -> str:
    return email.strip().lower()


def email_hash(email: str) -> str:
    key = get_settings().lms_pii_hash_key.encode()
    return hmac.new(key, normalize_email(email).encode(), hashlib.sha256).hexdigest()


def encrypt_email(email: str) -> tuple[str, str]:
    """(email_enc, email_hash). Raises 503 when the PII keys are not configured - emails are never stored in clear."""
    f = _fernet()
    if f is None or not get_settings().lms_pii_hash_key:
        raise HTTPException(503, "Email storage is not configured (KANVAS_LMS_PII_ENCRYPTION_KEY / KANVAS_LMS_PII_HASH_KEY)")
    e = normalize_email(email)
    return f.encrypt(e.encode()).decode(), email_hash(e)


def decrypt_email(enc: str | None) -> str | None:
    if not enc:
        return None
    f = _fernet()
    if f is None:
        return None
    try:
        return f.decrypt(enc.encode()).decode()
    except Exception:
        return None
