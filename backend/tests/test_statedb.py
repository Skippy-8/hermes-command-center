import hashlib
import re
import sqlite3
from pathlib import Path

import pytest

from hcc import settings, statedb


def _make_wal_db(path: Path) -> None:
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, cwd TEXT, hidden INTEGER, title TEXT, "
                 "display_name TEXT, source TEXT, model TEXT, git_branch TEXT, started_at REAL, ended_at REAL, "
                 "end_reason TEXT, last_activity_at REAL, message_count INT, tool_call_count INT, input_tokens INT, "
                 "output_tokens INT, cache_read_tokens INT, reasoning_tokens INT, estimated_cost_usd REAL, "
                 "archived INT, pinned INT, parent_session_id TEXT)")
    conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, "
                 "tool_call_id TEXT, tool_calls TEXT, tool_name TEXT, timestamp REAL, token_count INT, "
                 "finish_reason TEXT, reasoning TEXT, reasoning_content TEXT, active INT)")
    home = settings.HOME
    conn.executemany("INSERT INTO sessions (id, cwd, started_at) VALUES (?, ?, ?)", [
        ("ok", f"{home}/Projects/open-bps", 1.0),
        ("secret", f"{home}/Clients/forms", 2.0),
        ("nocwd", None, 3.0),
    ])
    conn.execute("INSERT INTO messages (session_id, role, content, timestamp) VALUES ('ok', 'user', 'hi', 1)")
    conn.execute("INSERT INTO messages (session_id, role, content, timestamp) VALUES ('secret', 'user', 'x', 1)")
    conn.commit()
    conn.close()  # last connection closing checkpoints and removes -wal/-shm


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def test_plain_ro_would_create_wal_files(tmp_path):
    # Why read() checks first: SQLite creates -wal/-shm for a read-only WAL connection.
    db = tmp_path / "state.db"
    _make_wal_db(db)
    conn = statedb._open(db, immutable=False)
    conn.execute("SELECT 1 FROM sessions").fetchone()
    conn.close()
    assert Path(f"{db}-shm").exists()


def test_no_wal_files_uses_immutable_and_creates_nothing(tmp_path):
    db = tmp_path / "state.db"
    _make_wal_db(db)
    assert not Path(f"{db}-wal").exists() and not Path(f"{db}-shm").exists()
    before = _sha(db)
    out = statedb.list_sessions(db=db)
    assert out["open_mode"] == "ro+immutable"
    assert {s["id"] for s in out["sessions"]} == {"ok", "nocwd"}
    assert out["hidden_by_privacy"] == 1
    assert _sha(db) == before
    assert not Path(f"{db}-wal").exists() and not Path(f"{db}-shm").exists()
    statedb.session_messages("ok", db=db)
    statedb.status(db=db)
    assert not Path(f"{db}-wal").exists() and not Path(f"{db}-shm").exists()


def test_plain_ro_used_when_writer_is_live(tmp_path):
    db = tmp_path / "state.db"
    _make_wal_db(db)
    writer = sqlite3.connect(db)
    writer.execute("SELECT count(*) FROM sessions").fetchone()  # opening a WAL db creates -shm
    try:
        assert Path(f"{db}-shm").exists()
        assert statedb.status(db=db)["open_mode"] == "ro"
    finally:
        writer.close()


def test_denied_session_is_indistinguishable_from_missing(tmp_path):
    db = tmp_path / "state.db"
    _make_wal_db(db)
    assert statedb.session_messages("secret", db=db) is None
    assert statedb.session_messages("nope", db=db) is None
    assert statedb.session_messages("ok", db=db)["messages"][0]["content"] == "hi"


def test_connection_is_query_only(tmp_path):
    db = tmp_path / "state.db"
    _make_wal_db(db)
    conn = statedb._open(db, immutable=True)
    with pytest.raises(sqlite3.OperationalError):
        conn.execute("CREATE TABLE t (x)")
    conn.close()


def test_module_contains_no_write_sql():
    src = Path(statedb.__file__).read_text()
    code = re.sub(r'"""[\s\S]*?"""', "", src)  # docstrings may mention them in prose
    for word in ("INSERT", "UPDATE", "DELETE", "DROP", "CREATE", "ALTER", "VACUUM", "ATTACH", "REPLACE",
                 "journal_mode", "wal_checkpoint"):
        assert word not in code, word


@pytest.mark.skipif(not settings.STATE_DB.exists(), reason="no real state.db")
def test_real_state_db_is_not_modified():
    db = settings.STATE_DB
    files = (Path(f"{db}-wal"), Path(f"{db}-shm"))
    hermes_stopped = not any(f.exists() for f in files)
    before = _sha(db)
    statedb.status()
    statedb.list_sessions()
    if hermes_stopped:  # with Hermes running, both files and the db legitimately change under us
        assert not any(f.exists() for f in files)
        assert _sha(db) == before


def test_project_history_filters_before_limit_and_respects_segment_boundary(tmp_path):
    db = tmp_path / "state.db"
    _make_wal_db(db)
    base = settings.HOME / "Projects/open-bps"
    with sqlite3.connect(db) as conn:
        conn.executemany("INSERT INTO sessions (id, cwd, started_at) VALUES (?, ?, ?)", [
            ("nested", f"{base}/src", 4),
            ("other", f"{base}-sources", 5),
        ])
    before = _sha(db)
    result = statedb.list_sessions(limit=1, db=db, project_cwd=base)
    assert [s["id"] for s in result["sessions"]] == ["nested"]
    all_ = statedb.list_sessions(db=db, project_cwd=base)
    assert {s["id"] for s in all_["sessions"]} == {"ok", "nested"}
    assert _sha(db) == before
