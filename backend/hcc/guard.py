"""Server-side path guard. Every request-supplied path goes through `resolve()`.

Matching happens after `~` expansion and `realpath` (symlinks and `..` resolved), and is
case- and Unicode-normalization-insensitive because APFS is both by default. The lexical
(pre-symlink) form is checked too, so a denied name can't hide behind a symlink either way.
"""

from __future__ import annotations

import os
import unicodedata
from dataclasses import dataclass
from pathlib import Path

from . import settings


class PathDenied(Exception):
    def __init__(self, rule: str):
        super().__init__(rule)
        self.rule = rule


@dataclass(frozen=True)
class _Rule:
    id: str
    # Folded components relative to $HOME.
    under_home: tuple[str, ...]
    # True when the pattern ends in `*`: the last component then matches as a prefix.
    prefix: bool


def _fold(s: str) -> str:
    return unicodedata.normalize("NFC", s).casefold()


def _rules() -> tuple[_Rule, ...]:
    # Built per call from settings, so tests can swap the configured patterns.
    out = []
    for pattern in settings.DENY_UNDER_HOME:
        parts = tuple(_fold(p) for p in pattern.split("/") if p)
        out.append(_Rule(pattern, parts[:-1] + (parts[-1].rstrip("*"),), parts[-1].endswith("*")))
    return tuple(out)


def _home_parts() -> tuple[tuple[str, ...], ...]:
    # $HOME itself may be reached through a symlink (or not); accept both spellings.
    homes = {os.path.normpath(str(settings.HOME)), os.path.realpath(settings.HOME)}
    return tuple(tuple(_fold(p) for p in Path(h).parts) for h in homes)


def denied_rule(path: str | os.PathLike[str]) -> str | None:
    """Return the id of the first deny rule `path` matches, or None if it is allowed."""
    expanded = os.path.expanduser(os.fspath(path))
    if not os.path.isabs(expanded):
        return "relative-path"
    lexical = os.path.normpath(expanded)
    real = os.path.realpath(expanded)
    for candidate in {lexical, real}:
        parts = tuple(_fold(p) for p in Path(candidate).parts)
        if any(p.startswith(".env") for p in parts):
            return "dotenv"
        for home in _home_parts():
            if parts[: len(home)] != home:
                continue
            rel = parts[len(home):]
            for rule in _rules():
                n = len(rule.under_home)
                if len(rel) < n or rel[: n - 1] != rule.under_home[:-1]:
                    continue
                last, want = rel[n - 1], rule.under_home[-1]
                matched = last.startswith(want) if rule.prefix else last == want
                if matched:
                    return rule.id
    return None


def resolve(path: str | os.PathLike[str]) -> Path:
    """Return the real path, or raise PathDenied."""
    rule = denied_rule(path)
    if rule:
        raise PathDenied(rule)
    return Path(os.path.realpath(os.path.expanduser(os.fspath(path))))


def is_allowed(path: str | os.PathLike[str] | None) -> bool:
    return path is not None and denied_rule(path) is None
