import json
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient
from hcc import audit, claude_archive, security, settings, skills
from hcc.main import create_app


def test_skill_catalog_and_preview_are_scoped(tmp_path, monkeypatch):
    root = tmp_path / "installed"
    (root / "one").mkdir(parents=True)
    (root / "one/SKILL.md").write_text('---\nname: One\ndescription: >\n  A folded\n  description.\n---\nBody')
    tools = tmp_path / "Tools"
    tools.mkdir()
    (tools / "SKILL.md").write_text("clone-only")
    (root / "clone").symlink_to(tools)
    (root / "secret").mkdir()
    (root / "secret/SKILL.md").symlink_to(tmp_path / ".env")
    (tmp_path / ".env").write_text("private")
    monkeypatch.setattr(settings, "HOME", tmp_path)
    monkeypatch.setattr(settings, "SKILL_ROOTS", {"test": root})
    data = skills.catalog()
    assert len(data["skills"]) == 1
    item = data["skills"][0]
    assert item["description"] == "A folded description."
    assert skills.preview(item["id"])["body"].endswith("Body")
    assert skills.preview("../../.env") is None
    (root / "one/SKILL.md").unlink()
    (root / "one/SKILL.md").symlink_to(tmp_path / ".env")
    assert skills.preview(item["id"]) is None


def test_preview_is_capped(tmp_path, monkeypatch):
    (tmp_path / "long").mkdir()
    (tmp_path / "long/SKILL.md").write_text("a" * 21_000)
    monkeypatch.setattr(settings, "SKILL_ROOTS", {"test": tmp_path})
    item = skills.catalog()["skills"][0]
    assert skills.preview(item["id"])["truncated"] is True
    assert len(skills.preview(item["id"])["body"]) == 20_000


def test_audit_readonly_probe_preserves_database(tmp_path, monkeypatch):
    db = tmp_path / "state.db"
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE TABLE sessions (id TEXT)")
        conn.execute("INSERT INTO sessions VALUES ('keep')")
    before = db.read_bytes()
    monkeypatch.setattr(settings, "STATE_DB", db)
    monkeypatch.setattr(audit, "_lsof", lambda args: "")
    assert audit.database()[0]["status"] == "pass"
    assert db.read_bytes() == before
    assert not Path(str(db) + "-wal").exists()
    assert not Path(str(db) + "-shm").exists()


def test_listener_evidence_distinguishes_missing_external(monkeypatch):
    monkeypatch.setattr(audit, "_lsof", lambda args: "p123\ncnode\nn127.0.0.1:49502\np456\ncomni\nn*:20128\n")
    checks = {x["id"]: x for x in audit.listeners()}
    assert checks["listener-49500"]["status"] == "unknown"
    assert checks["listener-49502"]["status"] == "pass"
    assert checks["listener-20128"]["status"] == "warning"


def test_bundle_scan_returns_evidence_without_secrets(tmp_path, monkeypatch):
    static = tmp_path / ".next/static"
    static.mkdir(parents=True)
    secret = "test-secret-123456789"
    monkeypatch.setattr(settings, "FRONTEND_ROOT", tmp_path)
    monkeypatch.setattr(security, "_read_bridge_token", lambda: secret)
    monkeypatch.setattr(audit.memory, "read_token", lambda: "other-memory-value")
    monkeypatch.setattr(audit.omniroute, "read_api_key", lambda: "other-omni-value")
    (static / "client.js").write_text(secret)
    result = audit.bundles()
    assert result["status"] == "fail"
    assert secret not in json.dumps(result)
    (static / "client.js").write_text("safe")
    assert audit.bundles()["status"] == "pass"
    monkeypatch.setattr(security, "_read_bridge_token", lambda: None)
    assert audit.bundles()["status"] == "unknown"


def test_guard_and_request_gate_audit(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "RUNTIME_DIR", tmp_path)
    assert audit.path_guard()["status"] == "pass"
    assert audit.request_gate("test-token")["status"] == "pass"
    assert list(tmp_path.iterdir()) == []


def test_new_endpoints_use_request_gate(tmp_path, monkeypatch):
    (tmp_path / "one").mkdir()
    (tmp_path / "one/SKILL.md").write_text("safe preview")
    monkeypatch.setattr(settings, "SKILL_ROOTS", {"test": tmp_path})
    monkeypatch.setattr(audit, "inspect", lambda token: {"checks": [], "scope": "read-only"})
    client = TestClient(security.RequestGate(create_app("test-token"), "test-token"))
    headers = {"host": "127.0.0.1:49500", "x-hcc-token": "test-token"}
    assert client.get("/skills", headers={"host": "127.0.0.1:49500"}).status_code == 403
    item = client.get("/skills", headers=headers).json()["skills"][0]
    assert client.get(f"/skills/{item['id']}", headers=headers).json()["body"] == "safe preview"
    assert client.get("/skills/missing", headers=headers).status_code == 404
    assert client.get("/audit", headers=headers).status_code == 200
    assert client.get("/state/sessions?project_id=missing", headers=headers).status_code == 404


def test_category_shelves_and_installed_symlinks_are_discovered(tmp_path, monkeypatch):
    root = tmp_path / "installed"
    nested = root / "software-development" / "parser"
    nested.mkdir(parents=True)
    (nested / "SKILL.md").write_text("---\nname: Parser\n---\nSafe")
    shared = tmp_path / "shared" / "reader"
    shared.mkdir(parents=True)
    (shared / "SKILL.md").write_text("Read-only")
    (root / "reader").symlink_to(shared)
    (root / "cycle").symlink_to(root)
    monkeypatch.setattr(settings, "SKILL_ROOTS", {"hermes": root})
    result = skills.catalog()["skills"]
    assert {x["folder"] for x in result} == {"software-development/parser", "reader"}
    assert skills.preview(next(x["id"] for x in result if x["folder"].endswith("parser")))["body"].endswith("Safe")


def test_claude_archive_scan_import_and_readback_are_separate(tmp_path, monkeypatch):
    source = tmp_path / "projects" / "-Users-demo-Demo"
    source.mkdir(parents=True)
    archive = source / "session.jsonl"
    archive.write_text(
        json.dumps({"type": "user", "cwd": str(tmp_path / "Demo"), "sessionId": "session-1", "timestamp": "2026-10-23T10:00:00Z", "message": {"role": "user", "content": [{"type": "text", "text": "Review this"}]}}) + "\n"
        + json.dumps({"type": "assistant", "cwd": str(tmp_path / "Demo"), "sessionId": "session-1", "timestamp": "2026-10-23T10:01:00Z", "message": {"role": "assistant", "model": "fixture", "content": [{"type": "text", "text": "Looks good"}]}}) + "\n"
    )
    store = tmp_path / "import.json"
    monkeypatch.setattr(claude_archive, "SOURCE_ROOT", tmp_path / "projects")
    monkeypatch.setattr(claude_archive, "STORE", store)
    before = archive.read_bytes()
    scan = claude_archive.scan()
    assert scan["count"] == 1 and scan["sessions"][0]["message_count"] == 2
    assert claude_archive.import_sessions()["imported"] == 1
    found = claude_archive.session(scan["sessions"][0]["archive_id"])
    assert [m["content"] for m in found["messages"]] == ["Review this", "Looks good"]
    assert archive.read_bytes() == before
