"""Hermes' own dashboard REST API, served by a headless `hermes serve` the bridge owns.

The bridge mints the session token in memory, hands it to the child through
HERMES_DASHBOARD_SESSION_TOKEN, and registers it for redaction. It never leaves the bridge.
"""

from __future__ import annotations

import asyncio
import os
import secrets
import signal
from typing import Any

import httpx

from . import hermes, settings
from .security import register_secret

_HEADER = "X-Hermes-Session-Token"


class HermesApiError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class HermesApi:
    def __init__(self, port: int = settings.HERMES_API_PORT):
        self.base = f"http://127.0.0.1:{port}"
        self.port = port
        self.token = secrets.token_urlsafe(32)
        register_secret(self.token)
        self.proc: asyncio.subprocess.Process | None = None
        self._lock = asyncio.Lock()

    def _client(self, timeout: float = 20.0) -> httpx.AsyncClient:
        return httpx.AsyncClient(base_url=self.base, headers={_HEADER: self.token},
                                 timeout=httpx.Timeout(timeout, connect=2.0))

    async def _authorized(self) -> bool | None:
        """True: ours and answering. False: something answers but rejects our token. None: nothing."""
        try:
            async with self._client(5.0) as c:
                r = await c.get("/api/cron/delivery-targets")
        except httpx.HTTPError:
            return None
        return r.status_code == 200 if r.status_code in (200, 401, 403) else None

    async def ensure(self) -> None:
        async with self._lock:
            state = await self._authorized()
            if state:
                return
            if state is False:
                raise HermesApiError(f"another server on 127.0.0.1:{self.port} rejected the bridge's token", 503)
            env = {**hermes.env(), "HERMES_DASHBOARD_SESSION_TOKEN": self.token}
            self.proc = await asyncio.create_subprocess_exec(
                settings.HERMES_BIN, "serve", "--host", "127.0.0.1", "--port", str(self.port), "--skip-build",
                stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL, env=env, start_new_session=True,
            )
            for _ in range(120):
                await asyncio.sleep(0.5)
                if self.proc.returncode is not None:
                    raise HermesApiError(f"hermes serve exited ({self.proc.returncode})", 503)
                state = await self._authorized()
                if state:
                    return
                if state is False:
                    raise HermesApiError("hermes serve started but rejected the bridge's token", 503)
            raise HermesApiError("hermes serve did not become ready within 60 s", 504)

    async def request(self, method: str, path: str, *, json: Any = None, timeout: float = 20.0) -> Any:
        await self.ensure()
        sep = "&" if "?" in path else "?"
        try:
            async with self._client(timeout) as c:
                r = await c.request(method, f"{path}{sep}profile=default", json=json)
        except httpx.HTTPError as e:
            raise HermesApiError(f"Hermes API request failed: {type(e).__name__}") from e
        if r.status_code >= 400:
            try:
                detail = r.json().get("detail")
            except ValueError:
                detail = None
            raise HermesApiError(str(detail or f"Hermes API returned {r.status_code}"),
                                 r.status_code if r.status_code in (400, 404, 409, 422) else 502)
        return r.json() if r.content else None

    async def stop(self) -> None:
        proc = self.proc
        if proc is None or proc.returncode is not None:
            return
        for sig, wait in ((signal.SIGTERM, 5.0), (signal.SIGKILL, 2.0)):
            try:
                os.killpg(proc.pid, sig)
            except ProcessLookupError:
                return
            try:
                await asyncio.wait_for(proc.wait(), wait)
                return
            except TimeoutError:
                continue
