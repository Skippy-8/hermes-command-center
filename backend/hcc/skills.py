"""Read-only catalog of explicitly installed skill roots. Never scans ~/Tools."""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

from . import guard, settings

_CAP = 20_000


def _safe(path: Path) -> Path | None:
    try:
        real = guard.resolve(path)
        if real.is_relative_to((settings.HOME / "Tools").resolve()) or not real.is_file():
            return None
        return real
    except (OSError, guard.PathDenied):
        return None


def _metadata(body: str, fallback: str) -> tuple[str, str]:
    name, description = fallback, ""
    if not body.startswith("---\n"):
        return name, description
    front = body.split("---", 2)[1]
    for key in ("name", "description"):
        match = re.search(rf"^{key}:\s*([^\n]*)(?:\n((?:[ \t]+[^\n]*\n?)*))?", front, re.M)
        if not match:
            continue
        value = match[1].strip().strip("\"'")
        if value in ("|", ">", "|-", ">-"):
            value = " ".join((match[2] or "").split())
        if key == "name":
            name = value or fallback
        else:
            description = value
    return name[:200], description[:2000]


def _entries():
    for source, root in settings.SKILL_ROOTS.items():
        visited: set[Path] = set()

        def walk(folder: Path, relative: str, depth: int):
            try:
                real = guard.resolve(folder)
                if (depth > 8 or real in visited or not real.is_dir()
                        or real.is_relative_to((settings.HOME / "Tools").resolve())):
                    return
                visited.add(real)
                path = _safe(folder / "SKILL.md")
                if path and relative:
                    id_ = hashlib.sha256(f"{source}/{relative}".encode()).hexdigest()[:16]
                    yield id_, source, relative, path
                    return  # References and assets within a skill are not separate skills.
                for child in sorted(folder.iterdir(), key=lambda p: p.name.casefold()):
                    if not child.name.startswith("."):
                        yield from walk(child, f"{relative}/{child.name}".lstrip("/"), depth + 1)
            except (OSError, guard.PathDenied):
                return

        yield from walk(root, "", 0)


def catalog() -> dict:
    items, errors = [], []
    for source, root in settings.SKILL_ROOTS.items():
        if not root.is_dir():
            errors.append({"source": source, "error": "Skill root unavailable"})
    for id_, source, folder, path in _entries():
        try:
            with path.open(encoding="utf-8", errors="replace") as f:
                body = f.read(_CAP)
            name, description = _metadata(body, folder)
            items.append({"id": id_, "source": source, "folder": folder,
                          "name": name, "description": description})
        except OSError:
            errors.append({"source": source, "error": "An installed skill could not be read"})
    return {"skills": items, "errors": errors}


def preview(skill_id: str) -> dict | None:
    for id_, source, folder, path in _entries():
        if id_ != skill_id:
            continue
        try:
            with path.open(encoding="utf-8", errors="replace") as f:
                body = f.read(_CAP + 1)
            name, description = _metadata(body, folder)
            return {"id": id_, "source": source, "name": name, "description": description,
                    "body": body[:_CAP], "truncated": len(body) > _CAP}
        except OSError:
            return None
    return None
