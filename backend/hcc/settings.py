"""Fixed paths and ports. Nothing here is overridable from a request."""

from __future__ import annotations

import shutil
import tomllib
from pathlib import Path

HOME = Path.home()
REPO_ROOT = Path(__file__).resolve().parents[2]
RUNTIME_DIR = REPO_ROOT / ".hcc"
BRIDGE_TOKEN_FILE = RUNTIME_DIR / "bridge-token"

BIND_HOST = "127.0.0.1"
BIND_PORT = 49500
ALLOWED_HOSTS = frozenset({f"{BIND_HOST}:{BIND_PORT}"})

HERMES_HOME = HOME / ".hermes"
STATE_DB = HERMES_HOME / "state.db"
HERMES_CONFIG = HERMES_HOME / "config.yaml"
HERMES_ENV = HERMES_HOME / ".env"  # read for OMNIROUTE_API_KEY only (omniroute.py)
HERMES_BACKUPS = HERMES_HOME / "backups"
HERMES_BIN = shutil.which("hermes") or str(HOME / ".local" / "bin" / "hermes")

AI_MEMORY_URL = "http://127.0.0.1:49400"
AI_MEMORY_TOKEN_FILE = HOME / "Library" / "Application Support" / "ai-memory" / "auth-token"

OMNIROUTE_URL = "http://127.0.0.1:20128"

# Headless Hermes backend the bridge starts for its cron/blueprint REST API (loopback only).
HERMES_API_PORT = 49510
HERMES_CRON_OUTPUT = HERMES_HOME / "cron" / "output"
INBOX_STATE_FILE = RUNTIME_DIR / "inbox-state.json"
INBOX_LOCAL_FILE = RUNTIME_DIR / "inbox-local.json"

PROJECTS_DIR = HOME / "Projects"

# Personal folder rules live in a gitignored file (copy hcc.example.toml to hcc.local.toml).
LOCAL_CONFIG = REPO_ROOT / "hcc.local.toml"


def _load_local(path: Path) -> dict:
    try:
        data = tomllib.loads(path.read_text())
    except FileNotFoundError:
        return {}
    for key in ("deny", "extra_projects"):
        value = data.get(key, [])
        ok = isinstance(value, list) and all(
            isinstance(s, str) and s.strip("*/") and not s.startswith(("/", "~")) and ".." not in s.split("/")
            for s in value
        )
        if not ok:
            raise ValueError(f"{path.name}: '{key}' must be a list of folders relative to your home folder")
    return data


_LOCAL = _load_local(LOCAL_CONFIG)
# Folders under $HOME the bridge refuses. A trailing * matches any name that starts with the rest.
DENY_UNDER_HOME: tuple[str, ...] = tuple(_LOCAL.get("deny", ()))
EXTRA_PROJECTS = tuple(HOME / p for p in _LOCAL.get("extra_projects", ()))

MAX_LIVE_RUNS = 3
RUN_EVENT_BUFFER = 2000
RUN_IDLE_TIMEOUT_S = 30 * 60

SKILL_ROOTS = {"claude": HOME / ".claude" / "skills", "hermes": HERMES_HOME / "skills"}
FRONTEND_ROOT = REPO_ROOT / "frontend"
