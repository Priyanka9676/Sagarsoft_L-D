from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET = "dev-only-secret-change-me-before-deploying-0123456789"
_FORBIDDEN_LMS_SECRETS = {"", "changeme", "change-me", "secret", DEFAULT_SECRET}


class Settings(BaseSettings):
    """Runtime configuration. Override any value with a KANVAS_* env var or .env entry."""

    model_config = SettingsConfigDict(env_file=".env", env_prefix="KANVAS_", extra="ignore")

    # Postgres connection string, e.g. postgresql://user:password@host:5432/dbname (sslmode=require for a hosted database).
    # Required: the app does not start without it.
    database_url: str
    # The one Postgres schema every table lives in (core/database.py puts it on every table).
    db_schema: str = "public"

    # Origins that may call the API (the web app). Nothing else is allowed.
    # JSON list in the env var, e.g. KANVAS_CORS_ORIGINS='["http://localhost:5173"]'
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    scorm_dir: str = "scorm/packages"  # where extracted SCORM packages live
    scorm_max_upload_mb: int = 200
    scorm_max_extracted_mb: int = 1000
    scorm_max_files: int = 20000

    course_covers_dir: str = "course-covers"  # where uploaded course cover images live
    course_cover_max_upload_mb: int = 5
    # certificate template pictures (logos, background, signatures) kept as <dir>/<certificate_id>/<file>, waiting
    # uploads in <dir>/uploads/ (services/certificate_images.py)
    certificate_templates_dir: str = "certificate-templates"

    branding_dir: str = "branding"  # brand assets (logo, hero, favicon) kept as <branding_dir>/<folder>/<file>

    module_media_dir: str = "module-media"  # where uploaded module image/video/document attachments live
    module_media_max_upload_mb: int = 100  # generous enough for a short video clip

    maintenance_interval_seconds: int = 300  # 0 disables the background loop
    bcrypt_rounds: int = 12

    # ---- Microsoft sign-in (Entra ID / Azure AD) and employee sync -----------------------------------------
    # Read under the names Azure shows (no KANVAS_ prefix). All three empty: the sign-in page has email login only.
    azure_directory_id: str = Field("", validation_alias="AZURE_TENANT_ID")
    azure_client_id: str = Field("", validation_alias="AZURE_CLIENT_ID")
    azure_client_secret: str = Field("", validation_alias="AZURE_CLIENT_SECRET")
    # this API's callback address; it must be registered, exactly, as a "Web" redirect URI on the Azure app
    azure_redirect_uri: str = Field("http://localhost:8000/lms/auth/sso/callback", validation_alias="AZURE_REDIRECT_URI")

    # ---- LMS ----------------------------------------------------------------------------------------------
    # Every LMS field is read from `KANVAS_LMS_<NAME>`.
    # Secrets are only enforced by validate_lms(), which the LMS router calls at import so the app refuses to
    # start without a strong KANVAS_LMS_JWT_SECRET; Kanvas-only tooling (scripts, seeds) can still load Settings.
    lms_jwt_secret: str = ""
    lms_jwt_issuer: str = "kanvas-lms"
    lms_jwt_audience: str = "lms-api"
    lms_jwt_algorithm: str = "HS256"
    lms_access_token_minutes: int = Field(15, ge=1, le=15)
    lms_refresh_token_days: int = Field(7, ge=1, le=60)
    # how long a launched course stays open in the player unused (the launch cookie; every request is re-authorised)
    lms_launch_token_minutes: int = Field(120, ge=5, le=480)
    # strict | lax | none. "none" (default) is what the web app on its own domain needs: the player iframe is cross-site
    # there, and it is always sent as Secure (browsers drop SameSite=None cookies without it).
    lms_launch_cookie_samesite: str = "none"
    # Refresh cookie SameSite: strict | lax | none. "none" always sends the cookie as Secure
    # (browsers drop SameSite=None cookies that lack Secure), whatever KANVAS_LMS_COOKIE_SECURE says.
    lms_refresh_cookie_samesite: str = "none"
    # KANVAS_LMS_COOKIE_SECURE=false for plain-http local development only
    lms_cookie_secure: bool = True
    lms_hr_policy_dir: str = "hr-policy"  # General Policy Documents: <policy id>/<version>/<file>
    lms_hr_policy_max_upload_mb: int = Field(50, ge=1, le=500)
    lms_hr_policy_max_video_mb: int = Field(300, ge=1, le=2000)
    lms_max_login_attempts: int = 5
    lms_lockout_minutes: int = 15
    # Password of every user CREATED by a bulk upload, for now. Existing users keep their password. It does not meet the
    # LMS password policy (no digit): it only works for login, a new password chosen later must follow the policy.
    lms_bulk_import_default_password: str = "kanvas-employee"

    # outbound mail (all optional; without KANVAS_LMS_SMTP_HOST every send is logged as skipped_not_configured)
    lms_smtp_host: str = ""
    lms_smtp_port: int = 587
    lms_smtp_username: str = ""
    lms_smtp_password: str = ""
    lms_smtp_from: str = ""
    lms_smtp_starttls: bool = True
    # the LMS web address the button in every notification e-mail opens (e.g. https://lms.sagarsoft.in); empty: no button
    lms_app_url: str = ""
    # notifications by e-mail: off = in-app only (no e-mail is created, tested or resent); the SMTP settings above apply
    # only when this is on
    lms_email_notifications: bool = False

    # notifications (app/notifications): how often the scheduler sends the due reminders (upcoming classes,
    # assessment deadlines) and resends e-mails a restart interrupted; 0 turns it off. Reminders are sent once each
    # however often it runs.
    lms_notification_scheduler_minutes: int = Field(15, ge=0, le=1440)
    # how many times an interrupted e-mail is tried before it is marked failed (it can still be resent from the history)
    lms_notification_email_max_attempts: int = Field(3, ge=1, le=10)

    @field_validator("lms_jwt_algorithm")
    @classmethod
    def _lms_alg(cls, v: str) -> str:
        if v not in {"HS256", "HS384", "HS512"}:
            raise ValueError("KANVAS_LMS_JWT_ALGORITHM must be one of HS256, HS384, HS512")
        return v

    @property
    def scorm_path(self) -> Path:
        return Path(self.scorm_dir).resolve()

    @property
    def lms_hr_policy_path(self) -> Path:
        return Path(self.lms_hr_policy_dir).resolve()

    def validate_lms(self) -> None:
        """Fail-fast LMS checks. Messages name the setting only - never its value (it may be a secret)."""
        problems = []
        if self.lms_jwt_secret.strip().lower() in _FORBIDDEN_LMS_SECRETS or len(self.lms_jwt_secret) < 32:
            problems.append("KANVAS_LMS_JWT_SECRET is missing, a default value, or shorter than 32 characters")
        if "*" in self.cors_origins:
            problems.append("KANVAS_CORS_ORIGINS must list explicit origins (no '*')")
        if problems:
            raise RuntimeError("Invalid LMS configuration - " + "; ".join(problems))


@lru_cache
def get_settings() -> Settings:
    return Settings()
