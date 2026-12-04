"""Bridge token, request gate, and secret redaction.

Only the Next.js server talks to the bridge. A request must come from loopback, carry
`Host: 127.0.0.1:49500` (defeats DNS rebinding), carry the bridge token, and have no
`Origin` header (a browser never reaches the bridge directly, so any Origin is foreign).
"""

from __future__ import annotations

import hmac
import json
import os
import secrets
import time

from . import settings

TOKEN_HEADER = b"x-hcc-token"


def mint_bridge_token() -> str:
    """Write a fresh token to .hcc/bridge-token (0600) and return it. Called once per launch."""
    settings.RUNTIME_DIR.mkdir(mode=0o700, exist_ok=True)
    os.chmod(settings.RUNTIME_DIR, 0o700)
    token = secrets.token_urlsafe(32)
    fd = os.open(settings.BRIDGE_TOKEN_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token)
    os.chmod(settings.BRIDGE_TOKEN_FILE, 0o600)
    return token


class RequestGate:
    """Pure ASGI middleware, so SSE responses stream without buffering."""

    def __init__(self, app, token: str, allowed_hosts: frozenset[str] = settings.ALLOWED_HOSTS):
        self.app = app
        self.token = token.encode()
        self.allowed_hosts = allowed_hosts

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            return await self.app(scope, receive, send)
        reason = self._reject_reason(scope)
        if reason:
            body = json.dumps({"error": "forbidden", "reason": reason}).encode()
            await send({"type": "http.response.start", "status": 403,
                        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
            await send({"type": "http.response.body", "body": body})
            return
        await self.app(scope, receive, send)

    def _reject_reason(self, scope) -> str | None:
        client = scope.get("client")
        # uvicorn always fills an IP here; "testclient" is Starlette's TestClient.
        if client and client[0] not in ("127.0.0.1", "testclient"):
            return "client"
        headers = dict(scope.get("headers") or [])
        if headers.get(b"host", b"").decode("latin-1") not in self.allowed_hosts:
            return "host"
        if b"origin" in headers:
            return "origin"
        if not hmac.compare_digest(headers.get(TOKEN_HEADER, b""), self.token):
            return "token"
        return None


class _SecretCache:
    """Current values of every secret the bridge handles, for last-line redaction."""

    def __init__(self, ttl: float = 30.0):
        self.ttl = ttl
        self._values: tuple[str, ...] = ()
        self._at = 0.0

    def values(self) -> tuple[str, ...]:
        if time.monotonic() - self._at > self.ttl:
            from . import memory, omniroute  # local import: both modules import this one
            from .envfile import read_env_key

            found = list(_registered)
            readers = (memory.read_token, omniroute.read_api_key, _read_bridge_token,
                       lambda: read_env_key("CRAWL4AI_API_KEY"))
            for reader in readers:
                try:
                    v = reader()
                except Exception:
                    v = None
                if v and len(v) >= 8:
                    found.append(v)
            self._values, self._at = tuple(found), time.monotonic()
        return self._values


def _read_bridge_token() -> str | None:
    try:
        return settings.BRIDGE_TOKEN_FILE.read_text().strip()
    except OSError:
        return None


_registered: set[str] = set()


def register_secret(value: str) -> None:
    """Redact an in-memory secret (one that lives in no file) from every response."""
    if value and len(value) >= 8:
        _registered.add(value)
        _secrets._at = 0.0  # refresh on next use


_secrets = _SecretCache()


def redact(text: str) -> str:
    for v in _secrets.values():
        if v in text:
            text = text.replace(v, "[redacted]")
    return text
