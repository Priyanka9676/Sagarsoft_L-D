"""The layering of app (docs/ARCHITECTURE.md): routers -> services -> repositories.

- routers: HTTP in and out only. They call services and return what they answer; no session use, no repository or
  model imports.
- services: business rules. The only layer that ends or shapes a transaction (commit, flush, rollback); every other use
  of the session (queries, add, get, delete, refresh) goes through a repository.
- repositories: the database calls. They never commit, flush or roll back: that is the calling service's decision.

From SQLAlchemy, routers and services may import only the Session type (sqlalchemy.orm) and its errors (sqlalchemy.exc).
A failure names the file and line to move.
"""
from __future__ import annotations

import ast
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parent.parent / "app"
TESTS = Path(__file__).resolve().parent
ALLOWED_SQLALCHEMY = {"sqlalchemy.orm", "sqlalchemy.exc"}
TRANSACTION_CALLS = {"commit", "flush", "rollback"}
SESSION_CALLS = {"execute", "scalar", "scalars", "query", "add", "add_all", "delete", "get", "refresh", "merge", "expunge"}


def _modules(*folders: str) -> list[Path]:
    # app/notifications keeps its own routers / services / repositories: the same rules apply there
    return sorted(p for root in (APP, APP / "notifications") for folder in folders for p in (root / folder).rglob("*.py"))


def _session_calls(tree: ast.AST) -> list[tuple[int, str]]:
    """(line, method) of every `db.<method>(...)` / `<x>.db.<method>(...)` call."""
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            owner = node.func.value
            if (isinstance(owner, ast.Name) and owner.id == "db") or (isinstance(owner, ast.Attribute) and owner.attr == "db"):
                found.append((node.lineno, node.func.attr))
    return found


def _sqlalchemy_imports(tree: ast.AST) -> list[str]:
    found = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module and node.module.split(".")[0] == "sqlalchemy":
            if node.module not in ALLOWED_SQLALCHEMY:
                found.append(f"line {node.lineno}: from {node.module} import ...")
        elif isinstance(node, ast.Import):
            found += [f"line {node.lineno}: import {a.name}" for a in node.names if a.name.split(".")[0] == "sqlalchemy"]
    return found


def _violations(path: Path) -> list[str]:
    """Services (and anything above them): SQLAlchemy imports and session calls other than commit/flush/rollback."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return _sqlalchemy_imports(tree) + [
        f"line {line}: db.{method}(...)" for line, method in _session_calls(tree) if method in SESSION_CALLS
    ]


def _ids(p: Path) -> str:
    return str(p.relative_to(APP))


@pytest.mark.parametrize("path", _modules("services"), ids=_ids)
def test_services_leave_database_calls_to_repositories(path: Path):
    assert _violations(path) == [], f"{_ids(path)} uses the session itself; move it into app/repositories"


@pytest.mark.parametrize("path", _modules("routers"), ids=_ids)
def test_routers_only_call_services(path: Path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    problems = _sqlalchemy_imports(tree) + [f"line {line}: db.{method}(...)" for line, method in _session_calls(tree)]
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module and node.module.lstrip(".").split(".")[0] in ("repositories", "models"):
            problems.append(f"line {node.lineno}: from {node.module} import ...")
    assert problems == [], f"{_ids(path)} does more than call services; move it into app/services"


@pytest.mark.parametrize("path", _modules("repositories"), ids=_ids)
def test_repositories_leave_transactions_to_services(path: Path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    problems = [f"line {line}: db.{method}()" for line, method in _session_calls(tree) if method in TRANSACTION_CALLS]
    assert problems == [], f"{_ids(path)} commits, flushes or rolls back; the calling service decides that"


def test_the_check_catches_a_query():
    """The rule itself works: a service that queries is caught."""
    sample = TESTS / "_architecture_sample.py"
    sample.write_text(
        "from sqlalchemy import select\n\ndef f(ctx):\n    ctx.db.add(1)\n    ctx.db.commit()\n    return ctx.db.scalars(select(1))\n",
        encoding="utf-8",
    )
    try:
        assert len(_violations(sample)) == 3  # the import, add and scalars; commit is allowed in a service
    finally:
        sample.unlink()


# ---------------------------------------------------------------------------------------------------- one schema, one base
def test_every_table_is_on_the_one_audited_base():
    """Every model carries is_active, created_at, modified_at, created_by and modified_by (app/core/database.AuditedBase),
    and none has a tenant_id or an encrypted e-mail column."""
    from app import models  # noqa: F401  (registers every table)
    from app.core.database import Base

    audit = {"is_active", "created_at", "modified_at", "created_by", "modified_by"}
    for table in Base.metadata.tables.values():
        columns = {c.name for c in table.columns}
        assert audit <= columns, f"{table.name} lacks {sorted(audit - columns)}"
        assert not columns & {"tenant_id", "updated_by", "updated_at", "email_enc", "email_hash"}, table.name


def test_no_code_reads_a_tenant_column_or_a_pii_key():
    """The words that belonged to the multi-tenant design must not come back in code that touches the database."""
    banned = ("tenant_id", "email_enc", "email_hash", "pii_encryption_key", "pii_hash_key", "tenant_courses")
    for path in sorted(APP.rglob("*.py")):
        text = path.read_text("utf-8")
        for word in banned:
            assert word not in text, f"{path.relative_to(APP)} mentions {word}"

