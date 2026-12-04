"""Read one named key from ~/.hermes/.env. Every other line is skipped unread."""

from __future__ import annotations

from . import settings


def read_env_key(name: str) -> str | None:
    try:
        with open(settings.HERMES_ENV, encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if s.startswith("export "):
                    s = s[7:].lstrip()
                if s.startswith(name + "="):
                    return s.split("=", 1)[1].strip().strip("\"'") or None
    except OSError:
        return None
    return None
