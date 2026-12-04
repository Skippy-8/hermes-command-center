"""Read-only inspector for ~/.hermes/state.db.

state.db is in WAL mode. A `mode=ro` connection never writes the database, but SQLite (3.22+)
will *create* missing -wal/-shm files next to it. So we check first:
  - both -wal and -shm exist (Hermes is running): plain `mode=ro` uses them, creates nothing;
  - otherwise (Hermes stopped, nothing is writing): `mode=ro&immutable=1`, which creates nothing.
Connections are per-call and short-lived. The check is repeated after an immutable read, and a
read that raced a Hermes start is redone in plain `mode=ro`. The one remaining window is Hermes
deleting its WAL files between our check and open; the files SQLite would then create are empty.

This module issues SELECTs only. tests/test_statedb.py greps it for write statements.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from contextlib import closing
from pathlib import Path
from typing import TypeVar
from urllib.request import pathname2url

from . import guard, settings

T = TypeVar("T")
_TEXT_CAP = 20_000


def _wal_files_exist(db: Path) -> bool:
    return Path(f"{db}-wal").exists() and Path(f"{db}-shm").exists()


def _open(db: Path, immutable: bool) -> sqlite3.Connection:
    uri = f"file:{pathname2url(str(db))}?mode=ro" + ("&immutable=1" if immutable else "")
    conn = sqlite3.connect(uri, uri=True, timeout=2.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA query_only = 1")
    return conn


def read(fn: Callable[[sqlite3.Connection], T], db: Path = settings.STATE_DB) -> tuple[T, str]:
    """Run `fn` on a fresh read-only connection. Returns (result, open_mode)."""
    if _wal_files_exist(db):
        with closing(_open(db, immutable=False)) as conn:
            return fn(conn), "ro"
    with closing(_open(db, immutable=True)) as conn:
        result = fn(conn)
    if _wal_files_exist(db):  # Hermes started mid-read; the snapshot may be stale.
        with closing(_open(db, immutable=False)) as conn:
            return fn(conn), "ro"
    return result, "ro+immutable"


def _cap(v):
    if isinstance(v, str) and len(v) > _TEXT_CAP:
        return v[:_TEXT_CAP] + f"… [{len(v) - _TEXT_CAP} chars truncated]"
    return v


_SESSION_COLS = (
    "id, title, display_name, source, model, cwd, git_branch, started_at, ended_at, end_reason, "
    "last_activity_at, message_count, tool_call_count, input_tokens, output_tokens, "
    "cache_read_tokens, reasoning_tokens, estimated_cost_usd, archived, pinned, parent_session_id"
)


def list_sessions(limit: int = 50, db: Path = settings.STATE_DB, project_cwd: Path | None = None) -> dict:
    def q(conn):
        clause, params = "", []
        if project_cwd is not None:
            prefix = str(project_cwd).rstrip("/")
            clause = "AND (cwd = ? OR substr(cwd, 1, ?) = ?) "
            params = [prefix, len(prefix) + 1, prefix + "/"]
        rows = conn.execute(
            f"SELECT {_SESSION_COLS} FROM sessions WHERE COALESCE(hidden, 0) = 0 {clause}"
            "ORDER BY COALESCE(last_activity_at, started_at) DESC LIMIT ?",
            (*params, limit),
        ).fetchall()
        return [dict(r) for r in rows]

    rows, mode = read(q, db)
    visible = [r for r in rows if r["cwd"] is None or guard.is_allowed(r["cwd"])]
    return {"sessions": visible, "hidden_by_privacy": len(rows) - len(visible), "open_mode": mode}


def session_messages(session_id: str, limit: int = 500, db: Path = settings.STATE_DB) -> dict | None:
    """None when the session doesn't exist or sits under a denied path (indistinguishable)."""

    def q(conn):
        s = conn.execute(f"SELECT {_SESSION_COLS} FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if s is None:
            return None
        msgs = conn.execute(
            "SELECT id, role, content, tool_call_id, tool_calls, tool_name, timestamp, token_count, "
            "finish_reason, COALESCE(reasoning, reasoning_content) AS reasoning "
            "FROM messages WHERE session_id = ? AND COALESCE(active, 1) = 1 ORDER BY id LIMIT ?",
            (session_id, limit),
        ).fetchall()
        return dict(s), [{k: _cap(m[k]) for k in m.keys()} for m in msgs]

    found, mode = read(q, db)
    if found is None:
        return None
    session, messages = found
    if session["cwd"] is not None and not guard.is_allowed(session["cwd"]):
        return None
    return {"session": session, "messages": messages, "open_mode": mode}


def status(db: Path = settings.STATE_DB) -> dict:
    (n,), mode = read(lambda c: c.execute("SELECT count(*) FROM sessions").fetchone(), db)
    return {"open_mode": mode, "wal_present": _wal_files_exist(db), "sessions": n}
