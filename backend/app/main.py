import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError

from .core.config import get_settings
from .core.constants import DISPLAY_TIMEZONE
from .core.database import check_db_connection, check_schema, engine
from .core.exceptions import ExcelValidationException
from .core.utils import set_display_tz
from .routers import public, router as lms_router  # /lms/...
from .services.maintenance import run_maintenance
from .notifications.services.scheduler import run_scheduled_notifications

log = logging.getLogger("kanvas")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


async def _maintenance_loop(interval: int) -> None:
    while True:
        try:
            await asyncio.to_thread(run_maintenance)
        except Exception:  # already logged; keep the loop alive
            pass
        await asyncio.sleep(interval)


async def _notification_loop(interval: int) -> None:
    """Reminders (upcoming classes, assessment deadlines) and resending interrupted e-mails. Each run is idempotent."""
    while True:
        try:
            await asyncio.to_thread(run_scheduled_notifications)
        except Exception:
            log.exception("Notification scheduler run failed")
        await asyncio.sleep(interval)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    check_db_connection()  # fail fast on a bad DB config; also warms the pool for the first requests
    check_schema()  # fail fast, with one clear message, when the database is still in an older layout
    set_display_tz(DISPLAY_TIMEZONE)
    tasks = []
    if settings.maintenance_interval_seconds > 0:
        tasks.append(asyncio.create_task(_maintenance_loop(settings.maintenance_interval_seconds)))
    if settings.lms_notification_scheduler_minutes > 0:
        tasks.append(asyncio.create_task(_notification_loop(settings.lms_notification_scheduler_minutes * 60)))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        engine.dispose()  # close pooled connections cleanly on shutdown


app = FastAPI(
    title="Sagarsoft LMS API",
    version="1.0.0",
    description="Backend of the Sagarsoft LMS: a learning management system.",
    lifespan=lifespan,
)


@app.exception_handler(ExcelValidationException)
async def excel_file_rejected(_request: Request, exc: ExcelValidationException):
    return JSONResponse(status_code=422, content={"detail": exc.message, "errors": exc.errors})


# Registered BEFORE the CORS middleware, so CORS wraps it: an unexpected error becomes a JSON 500 that still carries
# the CORS headers. Otherwise the browser can't read the response and the admin app reports "cannot reach the server".
@app.middleware("http")
async def unexpected_errors_as_json(request: Request, call_next):
    try:
        return await call_next(request)
    except (DataError, OverflowError):  # a number or date in the request is beyond what the database can hold
        log.warning("Out-of-range value on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=422, content={"detail": "A value in the request is out of range"})
    except Exception:
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": {
                "title": "Something went wrong",
                "message": "The server hit an unexpected error and nothing was saved. Please try again; if it keeps "
                "happening, contact support.",
            }},
        )


app.add_middleware(
    CORSMiddleware,  # only the origins listed in KANVAS_CORS_ORIGINS
    allow_origins=get_settings().cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],  # so the browser can use the name a download was sent with
)


app.include_router(public.router)  # files and branding shown without sign-in
app.include_router(lms_router)  # /lms/... : the LMS API (routers/__init__.py)
