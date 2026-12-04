"""Read and persist Claude Code's local JSONL session archive.

The source archive is never modified. Imported data lives in a separate, gitignored
Hermes runtime file so it cannot be confused with native Hermes state.db sessions.
"""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

from . import guard, settings

SOURCE_ROOT = settings.HOME / ".claude" / "projects"
STORE = settings.RUNTIME_DIR / "claude-code-import.json"
_TEXT_CAP = 100_000


def _id(path: Path) -> str:
    return hashlib.sha256(str(path).encode()).hexdigest()[:20]


def _text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts: list[str] = []
        for item in value:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                kind = item.get("type")
                if kind == "text" and isinstance(item.get("text"), str):
                    parts.append(item["text"])
                elif kind == "tool_use":
                    parts.append(f"[tool call: {item.get('name', 'unknown')}]\n{json.dumps(item.get('input', {}), ensure_ascii=False)}")
                elif kind == "tool_result":
                    parts.append(f"[tool result]\n{_text(item.get('content', ''))}")
        return "\n".join(p for p in parts if p)
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return ""


def _timestamp(value: Any) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def _files() -> list[Path]:
    if not SOURCE_ROOT.is_dir():
        return []
    return sorted(p for p in SOURCE_ROOT.glob("*/*.jsonl") if p.is_file())


def _summary(path: Path) -> dict[str, Any]:
    first: dict[str, Any] = {}
    messages = 0
    last: float | None = None
    model = None
    cwd = None
    session_id = path.stem
    try:
        with path.open(encoding="utf-8", errors="replace") as fh:
            for line in fh:
                try:
                    row = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not first:
                    first = row
                cwd = cwd or row.get("cwd")
                session_id = row.get("sessionId") or session_id
                ts = _timestamp(row.get("timestamp"))
                last = ts or last
                message = row.get("message")
                if isinstance(message, dict) and message.get("role") in {"user", "assistant"}:
                    messages += 1
                    model = model or message.get("model")
    except OSError:
        pass
    if cwd and not guard.is_allowed(cwd):
        cwd = None
    return {
        "archive_id": _id(path),
        "session_id": session_id,
        "project_path": cwd,
        "model": model,
        "started_at": _timestamp(first.get("timestamp")),
        "last_activity_at": last,
        "message_count": messages,
        "imported": False,
    }


def scan() -> dict[str, Any]:
    files = _files()
    imported = {x.get("archive_id") for x in _load().get("sessions", [])}
    sessions = [_summary(p) for p in files]
    for s in sessions:
        s["imported"] = s["archive_id"] in imported
    return {"source": str(SOURCE_ROOT), "sessions": sessions, "count": len(sessions), "imported_count": sum(s["imported"] for s in sessions)}


def _message(row: dict[str, Any], index: int) -> dict[str, Any] | None:
    message = row.get("message")
    if not isinstance(message, dict) or message.get("role") not in {"user", "assistant"}:
        return None
    content = _text(message.get("content", ""))
    if not content:
        return None
    return {
        "id": index,
        "role": message.get("role"),
        "content": content[:_TEXT_CAP],
        "timestamp": row.get("timestamp"),
        "model": message.get("model"),
    }


def _read(path: Path, summary: dict[str, Any]) -> dict[str, Any]:
    messages: list[dict[str, Any]] = []
    with path.open(encoding="utf-8", errors="replace") as fh:
        for index, line in enumerate(fh, 1):
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                continue
            msg = _message(row, index)
            if msg:
                messages.append(msg)
    return {**summary, "title": (messages[0]["content"].splitlines()[0][:120] if messages else "Imported Claude Code session"), "messages": messages}


def _load() -> dict[str, Any]:
    try:
        return json.loads(STORE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"version": 1, "sessions": []}


def _save(data: dict[str, Any]) -> None:
    settings.RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix="claude-code-import.", suffix=".tmp", dir=settings.RUNTIME_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
            fh.write("\n")
        os.replace(name, STORE)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def import_sessions(archive_ids: list[str] | None = None) -> dict[str, Any]:
    allowed = set(archive_ids) if archive_ids else None
    existing = _load()
    by_id = {x.get("archive_id"): x for x in existing.get("sessions", [])}
    imported = 0
    for path in _files():
        summary = _summary(path)
        if allowed is not None and summary["archive_id"] not in allowed:
            continue
        by_id[summary["archive_id"]] = _read(path, summary)
        imported += 1
    result = {"version": 1, "sessions": sorted(by_id.values(), key=lambda x: x.get("last_activity_at") or 0, reverse=True)}
    _save(result)
    return {"imported": imported, "sessions": len(result["sessions"]), "stored_at": str(STORE)}


def sessions(project_path: str | None = None) -> dict[str, Any]:
    values = _load().get("sessions", [])
    if project_path:
        values = [s for s in values if s.get("project_path") == project_path]
    return {"sessions": [{k: v for k, v in s.items() if k != "messages"} for s in values]}


def session(archive_id: str) -> dict[str, Any] | None:
    for item in _load().get("sessions", []):
        if item.get("archive_id") == archive_id:
            return item
    return None
