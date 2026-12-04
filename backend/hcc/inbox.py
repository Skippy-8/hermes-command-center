"""The inbox: what background work produced, newest first.

Sources: Hermes cron outputs (~/.hermes/cron/output/<job>/<timestamp>.md, read-only) and results
the bridge itself writes (model sweep) in .hcc/inbox-local.json. Read/dismissed flags live in
.hcc/inbox-state.json. Bodies are untrusted text for display only.
"""

from __future__ import annotations

import json
import os
import re
import time
import uuid
from datetime import datetime
from pathlib import Path

from . import settings

_BODY_CAP = 20_000
_LOCAL_CAP = 200
ITEM_ID = re.compile(r"^(cron:[a-f0-9]{12}:[\w-]{1,40}|local:[a-f0-9]{12})$")
_FILE_STEM = re.compile(r"^[\w-]{1,40}$")


def _load(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def _save(path: Path, data) -> None:
    settings.RUNTIME_DIR.mkdir(mode=0o700, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data))
    os.replace(tmp, path)


def _parse_cron_output(text: str) -> tuple[str, str]:
    """(title, response) from a Hermes cron output file."""
    title = "Scheduled bot"
    m = re.search(r"^# Cron Job: (.+)$", text, re.M)
    if m:
        title = m.group(1).strip()
    _, sep, response = text.partition("\n## Response\n")
    return title, (response if sep else text).strip()


def _cron_items(limit: int) -> list[dict]:
    root = settings.HERMES_CRON_OUTPUT
    files = []
    try:
        for job_dir in root.iterdir():
            if job_dir.is_dir() and re.fullmatch(r"[a-f0-9]{12}", job_dir.name):
                files += [f for f in job_dir.glob("*.md") if _FILE_STEM.match(f.stem)]
    except OSError:
        return []
    files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    items = []
    for f in files[:limit]:
        try:
            title, body = _parse_cron_output(f.read_text(errors="replace"))
        except OSError:
            continue
        if body == "[SILENT]":
            continue
        failed = body.startswith("[CRON_FAILURE]")
        items.append({
            "id": f"cron:{f.parent.name}:{f.stem}", "source": "cron", "job_id": f.parent.name,
            "title": title, "at": f.stat().st_mtime, "kind": "failure" if failed else "report",
            "body": body[:_BODY_CAP] + ("…" if len(body) > _BODY_CAP else ""),
        })
    return items


def add_local(title: str, body: str, *, kind: str = "report", at: float | None = None) -> str:
    items = _load(settings.INBOX_LOCAL_FILE, [])
    item_id = f"local:{uuid.uuid4().hex[:12]}"
    items.insert(0, {"id": item_id, "source": "bridge", "job_id": None, "title": title,
                     "at": at or time.time(), "kind": kind, "body": body[:_BODY_CAP]})
    _save(settings.INBOX_LOCAL_FILE, items[:_LOCAL_CAP])
    return item_id


def items(limit: int = 100) -> dict:
    state = _load(settings.INBOX_STATE_FILE, {"read": [], "dismissed": []})
    read, dismissed = set(state.get("read", [])), set(state.get("dismissed", []))
    merged = _cron_items(limit) + _load(settings.INBOX_LOCAL_FILE, [])
    merged = [i for i in merged if i["id"] not in dismissed]
    merged.sort(key=lambda i: i["at"], reverse=True)
    merged = merged[:limit]
    for i in merged:
        i["read"] = i["id"] in read
        i["at_iso"] = datetime.fromtimestamp(i["at"]).astimezone().isoformat(timespec="seconds")
    return {"items": merged, "unread": sum(1 for i in merged if not i["read"])}


def mark(item_id: str, action: str) -> None:
    state = _load(settings.INBOX_STATE_FILE, {"read": [], "dismissed": []})
    key = "read" if action == "read" else "dismissed"
    if item_id not in state.setdefault(key, []):
        state[key].append(item_id)
        state[key] = state[key][-2000:]
    if action == "dismiss" and item_id not in state.setdefault("read", []):
        state["read"].append(item_id)
    _save(settings.INBOX_STATE_FILE, state)
