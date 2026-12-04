"""Runs, their event ring buffers, and pending approvals. Transport-agnostic."""

from __future__ import annotations

import asyncio
import json
import os
import signal
import time
import uuid
from collections import deque
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .. import settings
from ..security import redact

_STR_CAP = 20_000
TERMINAL = frozenset({"closed", "cancelled", "error"})


def cap(v: Any) -> Any:
    if isinstance(v, str):
        return v if len(v) <= _STR_CAP else v[:_STR_CAP] + f"… [{len(v) - _STR_CAP} chars truncated]"
    if isinstance(v, dict):
        return {k: cap(x) for k, x in v.items()}
    if isinstance(v, list):
        return [cap(x) for x in v]
    return v


@dataclass
class Event:
    id: int
    type: str
    data: str  # JSON, already capped and redacted


@dataclass
class PendingApproval:
    id: str
    options: list[dict]
    future: asyncio.Future = field(repr=False)


class Run:
    def __init__(self, project_id: str, cwd: Path, transport: str, model: str | None):
        self.id = uuid.uuid4().hex[:12]
        self.project_id = project_id
        self.cwd = cwd
        self.transport = transport
        self.model = model
        self.status = "starting"
        self.session_id: str | None = None
        self.created_at = time.time()
        self.last_activity = time.monotonic()
        self.error: str | None = None
        self.cancel_requested = False
        self.proc: asyncio.subprocess.Process | None = None
        self.conn: Any = None  # ACP ClientSideConnection, ACP runs only
        self.task: asyncio.Task | None = None
        self.pending: dict[str, PendingApproval] = {}
        self.stderr_tail: deque[str] = deque(maxlen=50)
        self._events: deque[Event] = deque(maxlen=settings.RUN_EVENT_BUFFER)
        self._seq = 0
        self._wake = asyncio.Event()
        self._prompts: asyncio.Queue[str | None] = asyncio.Queue()

    # --- events ---------------------------------------------------------------------------

    def emit(self, type_: str, data: dict | None = None) -> None:
        self._seq += 1
        self.last_activity = time.monotonic()
        payload = redact(json.dumps(cap(data or {}), default=str, ensure_ascii=False))
        self._events.append(Event(self._seq, type_, payload))
        self._wake.set()
        self._wake = asyncio.Event()

    def set_status(self, status: str) -> None:
        if status != self.status:
            self.status = status
            self.emit("status", {"status": status})

    def finish(self, status: str, error: str | None = None) -> None:
        if self.status in TERMINAL:
            return
        for p in list(self.pending.values()):
            if not p.future.done():
                p.future.cancel()
        self.error = redact(error) if error else None
        self.set_status(status)
        self.emit("done", {"status": status, "error": self.error})

    @property
    def finished(self) -> bool:
        return self.status in TERMINAL

    async def events(self, after: int = 0) -> AsyncIterator[Event]:
        """Replay buffered events after `after`, then follow live until the run ends."""
        while True:
            wake = self._wake
            fresh = [e for e in self._events if e.id > after]
            if fresh and fresh[0].id > after + 1:
                yield Event(0, "gap", json.dumps({"missed_from": after + 1, "missed_to": fresh[0].id - 1}))
            for e in fresh:
                yield e
                after = e.id
            if self.finished and after >= self._seq:
                return
            await wake.wait()

    # --- prompts --------------------------------------------------------------------------

    def queue_prompt(self, text: str) -> None:
        self._prompts.put_nowait(text)

    async def next_prompt(self, timeout: float = settings.RUN_IDLE_TIMEOUT_S) -> str | None:
        """Next follow-up prompt, or None when the run is closed or has been idle too long."""
        try:
            return await asyncio.wait_for(self._prompts.get(), timeout)
        except TimeoutError:
            return None

    def request_close(self) -> None:
        self._prompts.put_nowait(None)

    # --- approvals ------------------------------------------------------------------------

    def add_approval(self, options: list[dict]) -> PendingApproval:
        p = PendingApproval(uuid.uuid4().hex[:10], options, asyncio.get_running_loop().create_future())
        self.pending[p.id] = p
        return p

    def resolve_approval(self, approval_id: str, option_id: str) -> bool:
        p = self.pending.get(approval_id)
        if p is None or p.future.done() or option_id not in {o["option_id"] for o in p.options}:
            return False
        p.future.set_result(option_id)
        return True

    # --- process --------------------------------------------------------------------------

    async def kill(self, grace: float = 5.0) -> None:
        """SIGTERM the process group (Hermes and its tool children), SIGKILL after `grace`."""
        proc = self.proc
        if proc is None or proc.returncode is not None:
            return
        for sig, wait in ((signal.SIGTERM, grace), (signal.SIGKILL, 2.0)):
            try:
                os.killpg(proc.pid, sig)
            except ProcessLookupError:
                return
            try:
                await asyncio.wait_for(proc.wait(), wait)
                return
            except TimeoutError:
                continue

    def summary(self) -> dict:
        return {
            "id": self.id, "project_id": self.project_id, "transport": self.transport, "model": self.model,
            "status": self.status, "session_id": self.session_id, "created_at": self.created_at,
            "pending_approvals": [p.id for p in self.pending.values() if not p.future.done()],
            "last_event_id": self._seq, "error": self.error,
        }


class RunLimitReached(Exception):
    pass


class RunRegistry:
    def __init__(self, max_live: int = settings.MAX_LIVE_RUNS):
        self.max_live = max_live
        self.runs: dict[str, Run] = {}

    def live(self) -> list[Run]:
        return [r for r in self.runs.values() if not r.finished]

    def add(self, run: Run) -> None:
        if len(self.live()) >= self.max_live:
            raise RunLimitReached
        self.runs[run.id] = run
        self._prune()

    def get(self, run_id: str) -> Run | None:
        return self.runs.get(run_id)

    def _prune(self, keep_finished: int = 50) -> None:
        done = sorted((r for r in self.runs.values() if r.finished), key=lambda r: r.created_at)
        for r in done[:-keep_finished] if len(done) > keep_finished else []:
            self.runs.pop(r.id, None)

    async def shutdown(self) -> None:
        for r in self.live():
            r.cancel_requested = True
            r.request_close()
            await r.kill(grace=2.0)
            if r.task:
                r.task.cancel()
