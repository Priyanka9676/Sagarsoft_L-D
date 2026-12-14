"""The database: engine, sessions, the declarative bases every model uses, and the per-request session dependencies."""
import logging
from collections.abc import Iterator
from datetime import datetime

from sqlalchemy import BigInteger, MetaData, case, create_engine, event, text
from sqlalchemy.ext.hybrid import hybrid_property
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
    """The one base every table extends: who and when it was created and last changed, and whether it is in use.
    Abstract, so it has no table of its own. Datetimes are naive UTC like the rest of the database.

    - `is_active`: the row is in use. False is a soft delete / a switched-off item (what older tables called `status`).
    - `created_at` / `modified_at` fill themselves.
    - `created_by` / `modified_by` hold the id of the user who did it (a plain integer, no foreign key, so the base
      stays free of table order). The session fills them from the signed-in user (`stamp_actor` below); a row written
      by a background job, a login or a script has none.

    A model adds its own `id` (the key types differ) and its own columns."""

    __abstract__ = True

    created_at: Mapped[datetime] = mapped_column(default=utcnow)
    modified_at: Mapped[datetime] = mapped_column(default=utcnow, onupdate=utcnow)
    created_by: Mapped[int | None] = mapped_column(BigInteger, default=None)
    modified_by: Mapped[int | None] = mapped_column(BigInteger, default=None)
    is_active: Mapped[bool] = mapped_column(default=True, server_default=text("true"), nullable=False)


class ActiveLabel:
    """Mixin for a table that older clients still see as `status`: "Active" / "Inactive", kept in `is_active`.
    `status` can be read, set (also as a constructor argument) and used in queries; the column is only `is_active`."""

    is_active: bool

    @hybrid_property
    def status(self) -> str:
        return "Active" if self.is_active else "Inactive"

    @status.inplace.setter
    def _status_setter(self, value: str) -> None:
        self.is_active = value == "Active"

    @status.inplace.expression
    @classmethod
    def _status_expression(cls):
        return case((cls.is_active.is_(True), "Active"), else_="Inactive")


ACTOR_KEY = "actor_id"  # Session.info key: the signed-in user's id (set by security.current_user)


@event.listens_for(Session, "before_flush")
def stamp_actor(session: Session, _flush_context, _instances) -> None:
    """Fills created_by / modified_by of every audited row the session writes, from the signed-in user."""
    actor = session.info.get(ACTOR_KEY)
    if actor is None:
        return
    for row in session.new:
        if isinstance(row, AuditedBase):
            if row.created_by is None:
                row.created_by = actor
            if row.modified_by is None:
                row.modified_by = actor
    for row in session.dirty:
        if isinstance(row, AuditedBase) and session.is_modified(row, include_collections=False):
            row.modified_by = actor


def check_db_connection() -> None:
    """Open one connection and run `SELECT 1`. Called once at startup so a bad DB config fails immediately
    with a clear error; the connection goes back to the pool afterwards, ready for the first requests."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        log.exception("Cannot connect to the database - check KANVAS_DATABASE_URL")
        raise


def schema_problems() -> list[str]:
    """What stops the models from working against the real database: tables and columns the models use that are
    missing, and leftover NOT NULL columns (no default) that the models no longer fill (left over from an older layout).
    One catalogue query, so it costs a single round trip."""
    from .. import models  # noqa: F401  (makes sure every model is registered on Base.metadata)

    schema = Base.metadata.schema
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT table_name, column_name, is_nullable, column_default, is_identity "
                "FROM information_schema.columns WHERE table_schema = :schema"
            ),
            {"schema": schema},
        ).all()
    existing: dict[str, dict[str, tuple]] = {}
    for table, column, nullable, default, identity in rows:
        existing.setdefault(table, {})[column] = (nullable, default, identity)

    problems: list[str] = []
    for table in Base.metadata.sorted_tables:
        have = existing.get(table.name)
        if have is None:
            problems.append(f"table {table.name} does not exist")
            continue
        missing = [c.name for c in table.columns if c.name not in have]
        if missing:
            problems.append(f"{table.name}: missing column(s) {', '.join(missing)}")
        known = {c.name for c in table.columns}
        stale = [
            name for name, (nullable, default, identity) in have.items()
            if name not in known and nullable == "NO" and default is None and identity != "YES"
        ]
        if stale:
            problems.append(f"{table.name}: old required column(s) {', '.join(stale)} that the app no longer fills")
    return problems


def check_schema() -> None:
    """Called once at startup, after the connection check. Stops the app with one readable message when the database
    is still in an older layout, instead of a different 'column does not exist' error on every request and job."""
    problems = schema_problems()
    if not problems:
        return
    shown = "\n  - ".join(problems[:25])
    more = f"\n  ... and {len(problems) - 25} more" if len(problems) > 25 else ""
    message = (
        f"The database schema '{_settings.db_schema}' does not match the application's models:\n  - {shown}{more}\n"
        "Run the scripts in backend/sql_change_scripts/ that this database has not had yet, oldest date folder first "
        "(the folders are dated DD-MM-YYYY), or `python -m app.setup_db` on a new database."
    )
    log.error(message)
    raise RuntimeError(message)


def get_read_db() -> Iterator[Session]:
    """A session for read-only routes only - see `ReadSessionLocal`'s comment above."""
    db = ReadSessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_db() -> Iterator[Session]:
    """One session (= one transaction) per request. Routes commit explicitly; an unhandled error rolls back."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
