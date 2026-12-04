"""The project allowlist: direct subdirectories of ~/Projects plus the two named extras.

Clients refer to projects by an opaque id, never by path.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

from . import guard, settings


def _id(path: Path) -> str:
    return hashlib.sha256(str(path).encode()).hexdigest()[:16]


def list_projects() -> list[dict]:
    candidates: list[Path] = []
    if settings.PROJECTS_DIR.is_dir():
        candidates += sorted(
            (p for p in settings.PROJECTS_DIR.iterdir() if not p.name.startswith(".") and p.is_dir()),
            key=lambda p: p.name.casefold(),
        )
    candidates += [p for p in settings.EXTRA_PROJECTS if p.is_dir()]
    out, seen = [], set()
    for p in candidates:
        try:
            real = guard.resolve(p)
        except guard.PathDenied:
            continue
        if real in seen:
            continue
        seen.add(real)
        out.append({"id": _id(real), "name": p.name, "path": str(real).replace(str(settings.HOME), "~", 1)})
    return out


def resolve_project(project_id: str) -> Path | None:
    for p in list_projects():
        if p["id"] == project_id:
            return Path(os.path.expanduser(p["path"]))
    return None
