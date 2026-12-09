"""The database: engine, sessions, the declarative bases every model uses, and the per-request session dependencies."""
import logging
from collections.abc import Iterator
from datetime import datetime

from sqlalchemy import MetaData, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .config import get_settings
from .utils import utcnow

_settings = get_settings()
log = logging.getLogger("kanvas.database")

# pool_pre_ping=False on purpose: at the network latency this app runs at (a remote Neon database), the
# ping is itself a full extra round trip on *every* checkout - measured ~200-250ms added per request for
# ~0 real benefit here (a single long-lived connection was confirmed to stay reusable across many requests
# in a row; if it ever *does* go stale, the next query just fails with a clear connection error instead of
# silently reconnecting - an acceptable trade for cutting every request's latency by a third).
engine = create_engine(_settings.database_url, pool_pre_ping=False, pool_recycle=1800)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

# A second, read-only "view" of the same engine: statements run in Postgres AUTOCOMMIT mode, so there's
# no implicit BEGIN ... ROLLBACK wrapping each query - measured roughly halving the cost of a simple read
# at this app's network latency (a remote Neon database: every round trip is expensive, and the wrapping
# is two of them - one to start the implicit transaction, one to end it - that a read never needed).
# `execution_options()` returns a proxy sharing the *same* connection pool as `engine`, not a second one.
#
# ONLY for genuinely read-only routes (`Depends(get_read_db)`). Autocommit means each statement commits
# on its own as it runs - anything that writes MUST use a normal `SessionLocal` session instead, or
# several statements meant to succeed or fail together (e.g. a change plus its audit log entry) would
# stop being atomic: an error partway through would leave the earlier statements committed, not rolled
# back with the rest.
read_engine = engine.execution_options(isolation_level="AUTOCOMMIT")
ReadSessionLocal = sessionmaker(bind=read_engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    # Every table gets this schema unless it names its own - so every statement SQLAlchemy compiles for
    # it (CREATE TABLE, SELECT, INSERT, foreign keys, everything) is schema-qualified right in the SQL
    # text: "<schema>"."<table>". Deliberately NOT done with a session-level `SET search_path` instead:
    # Neon's pooled connection string (the "-pooler" host) runs PgBouncer in transaction mode, which can
    # hand different statements from the very same app-level connection to different backend Postgres
    # processes - session state set on one statement is not guaranteed to still be set for the next one,
    # confirmed the hard way (SHOW search_path read back the value just set, then a `create_all` right
    # after it silently created nothing, because its own statements landed on a backend that never saw
    # that SET). Baking the schema into the metadata means no statement ever depends on session state.
    metadata = MetaData(schema=_settings.db_schema)


class AuditedBase(Base):
    """Columns every NEW table gets: id plus who/when created and last changed. Abstract, so it has no table
    of its own; LmsBase below extends it and adds its schema. Datetimes are naive UTC like the
    rest of the database. created_by / updated_by hold a platform user id (plain integers, no foreign key,
    so the base stays schema-agnostic); the application sets them, the timestamps fill themselves."""

    __abstract__ = True

    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    modified_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)
    created_by: Mapped[int | None] = mapped_column(default=None)
    updated_by: Mapped[int | None] = mapped_column(default=None)
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true", nullable=False)


# Base for the LMS tables, in KANVAS_LMS_SCHEMA. It shares Base.metadata (so relationships and foreign keys resolve
# across schemas) but an explicit schema in __table_args__ overrides its default `db_schema`. A model with its own
# constraints writes `__table_args__ = (UniqueConstraint(...), {"schema": _settings.lms_schema})`.
class LmsBase(AuditedBase):
    __abstract__ = True
    __table_args__ = {"schema": _settings.lms_schema}


def fk(schema: str, target: str) -> str:
    """Schema-qualified ForeignKey target, e.g. `ForeignKey(fk(_settings.db_schema, "tenants.id"))`."""
    return f"{schema}.{target}"


def check_db_connection() -> None:
    """Open one connection and run `SELECT 1`. Called once at startup so a bad DB config fails immediately
    with a clear error; the connection goes back to the pool afterwards, ready for the first requests."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        log.exception("Cannot connect to the database - check KANVAS_DATABASE_URL / KANVAS_DB_* settings")
        raise


def get_read_db() -> Iterator[Session]:
    """A session for read-only routes only - see `ReadSessionLocal`'s comment above."""
    db = ReadSessionLocal()
    try:
        yield db
    finally:
        db.close()


def kanvas_schema() -> str:
    return get_settings().db_schema


def kfk(target: str) -> str:
    """Foreign-key target inside the Kanvas schema, e.g. kfk("tenants.id")."""
    return fk(kanvas_schema(), target)


def get_db() -> Iterator[Session]:
    """One session (= one transaction) per request. Routes commit explicitly; an unhandled error rolls back."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
