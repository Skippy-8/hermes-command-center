"""On-demand local boundary evidence. Fixed targets only; secrets never leave this module."""
from __future__ import annotations

import os
import re
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from . import guard, memory, omniroute, security, settings, statedb


def check(id_: str, title: str, status: str, evidence: str) -> dict:
    return {"id": id_, "title": title, "status": status, "evidence": evidence}


def _lsof(args: list[str]) -> str | None:
    try:
        result = subprocess.run(["/usr/sbin/lsof", "-nP", *args], capture_output=True, text=True, timeout=5)
        return result.stdout if result.returncode in (0, 1) else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def listeners() -> list[dict]:
    raw = _lsof(["-iTCP:49500", "-iTCP:49502", "-iTCP:20128", "-sTCP:LISTEN", "-Fpcn"])
    if raw is None:
        return [check("listeners", "Server bindings", "unknown", "lsof could not inspect listening sockets.")]
    records, process, pid = [], "", ""
    for line in raw.splitlines():
        if line.startswith("p"):
            pid = line[1:]
        elif line.startswith("c"):
            process = line[1:]
        elif line.startswith("n"):
            records.append((line[1:], process, pid))
    results = []
    for port, name in ((49500, "Bridge"), (49502, "Frontend"), (20128, "OmniRoute")):
        found = [(address, proc, pid) for address, proc, pid in records if address.endswith(f":{port}")]
        outside = any(address != f"127.0.0.1:{port}" for address, _, _ in found)
        status = "unknown" if not found else ("warning" if port == 20128 else "fail") if outside else "pass"
        evidence = "; ".join(f"{proc} (PID {pid}) on {address}" for address, proc, pid in found) or "No listening socket observed."
        if outside and port == 20128:
            evidence += " OmniRoute is externally bound; this dashboard does not change its configuration."
        results.append(check(f"listener-{port}", f"{name} binding", status, evidence))
    return results


def database() -> list[dict]:
    db = settings.STATE_DB
    try:
        def probe(conn):
            query_only = bool(conn.execute("PRAGMA query_only").fetchone()[0])
            try:
                # The handle was opened with mode=ro by statedb.read, with query_only=1.
                # This cannot mutate state.db; the no-row statement must be refused.
                conn.execute("DELETE FROM sessions WHERE 0")
            except sqlite3.OperationalError as e:
                return query_only and "readonly" in str(e).lower()
            return False
        refused, mode = statedb.read(probe, db)
        result = check("database-readonly", "Hermes database read-only handle", "pass" if refused else "fail",
                       f"Open mode: {mode}; query_only enabled and write refused." if refused else "Read-only probe did not establish both protections.")
    except (OSError, sqlite3.Error):
        result = check("database-readonly", "Hermes database read-only handle", "unknown", "Database unavailable or schema could not be inspected.")
    paths = [str(p) for p in (db, Path(f"{db}-wal"), Path(f"{db}-shm")) if p.exists()]
    raw = _lsof(["-Fpc", "--", *paths]) if paths else None
    if raw is None:
        handles = check("database-handles", "Open database handles", "unknown", "Open handles could not be inspected.")
    else:
        entries, pid = [], ""
        for line in raw.splitlines():
            if line.startswith("p"):
                pid = line[1:]
            elif line.startswith("c"):
                entries.append(f"{line[1:]} (PID {pid})")
        handles = check("database-handles", "Open database handles", "pass", "; ".join(entries) or "No process currently holds the database files open.")
    return [result, handles]


def path_guard() -> dict:
    home = settings.HOME
    cases = {}
    for pattern in settings.DENY_UNDER_HOME:
        base = pattern.rstrip("*")
        cases[pattern] = [home / base, home / base.upper() / "file", home / "Projects/.." / base / "x"]
    cases["dotenv"] = [home / "Projects/test/.env", home / "Projects/test/.ENV.local/file"]
    passed = total = 0
    try:
        with tempfile.TemporaryDirectory(prefix="audit-", dir=settings.RUNTIME_DIR) as scratch:
            for i, (rule, paths) in enumerate(cases.items()):
                for path in paths:
                    total += 1
                    passed += guard.denied_rule(path) == rule
                link = Path(scratch) / f"probe-{i}"
                link.symlink_to(paths[0])
                total += 1
                passed += guard.denied_rule(link) == rule
        return check("path-guard", "Privacy path guard", "pass" if passed == total else "fail",
                     f"{passed}/{total} exact, case, traversal and symlink checks rejected by the expected rule.")
    except OSError:
        return check("path-guard", "Privacy path guard", "unknown", "Could not complete temporary symlink probes.")


def bundles() -> dict:
    root = settings.FRONTEND_ROOT / ".next" / "static"
    if not root.is_dir():
        return check("bundle-secrets", "Browser bundle secret scan", "unknown", "No production build found. Run npm run build, then recheck.")
    values, missing = [], []
    for label, reader in (("bridge token", security._read_bridge_token), ("ai-memory token", memory.read_token),
                          ("OmniRoute key", omniroute.read_api_key)):
        try:
            value = reader()
        except OSError:
            value = None
        if value:
            values.append(value.encode())
        else:
            missing.append(label)
    count = matches = public_secrets = skipped = 0
    try:
        for path in root.rglob("*"):
            if path.is_symlink():
                skipped += 1
                continue
            if not path.is_file():
                continue
            # Do not follow a directory symlink out of the fixed static root.
            if not path.resolve().is_relative_to(root.resolve()):
                skipped += 1
                continue
            body = path.read_bytes()
            count += 1
            matches += any(value in body for value in values)
            public_secrets += bool(re.search(rb"NEXT_PUBLIC_[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)", body))
    except OSError:
        return check("bundle-secrets", "Browser bundle secret scan", "unknown", "Build assets could not all be read.")
    status = "fail" if matches or public_secrets else "unknown" if missing or skipped or not count else "pass"
    evidence = f"{count} assets; {matches} contain a known secret; {public_secrets} contain public secret variable names."
    if missing:
        evidence += " Unavailable comparisons: " + ", ".join(missing) + "."
    if skipped:
        evidence += f" {skipped} symlink targets skipped."
    return check("bundle-secrets", "Browser bundle secret scan", status, evidence)


def request_gate(token: str) -> dict:
    gate = security.RequestGate(None, token)
    base = {"client": ("127.0.0.1", 1), "headers": [(b"host", b"127.0.0.1:49500"), (b"x-hcc-token", token.encode())]}
    cases = [
        ({**base, "headers": [(b"host", b"127.0.0.1:49500")]}, "token"),
        ({**base, "headers": [(b"host", b"foreign.example"), (b"x-hcc-token", token.encode())]}, "host"),
        ({**base, "headers": [*base["headers"], (b"origin", b"https://foreign.example")]}, "origin"),
        ({**base, "client": ("192.0.2.1", 1)}, "client"),
    ]
    passed = sum(gate._reject_reason(scope) == expected for scope, expected in cases)
    return check("request-gate", "Bridge request gate", "pass" if passed == len(cases) else "fail",
                 f"{passed}/{len(cases)} synthetic missing-token, foreign-host, foreign-origin and non-loopback cases rejected.")


def inspect(token: str) -> dict:
    settings.RUNTIME_DIR.mkdir(mode=0o700, exist_ok=True)
    checks = [*listeners(), *database(), path_guard(), request_gate(token), bundles()]
    return {"checked_at": datetime.now(timezone.utc).isoformat(), "checks": checks,
            "scope": "Dashboard boundaries only. Hermes tools are not sandboxed by this path guard."}
