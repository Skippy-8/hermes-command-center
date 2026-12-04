"""Drive `hermes acp` over stdio as an ACP client and translate its updates into run events.

Hermes never calls back for file or terminal access (it uses its own tools), so the client
implements only `session_update` and `request_permission`. Anything else gets
method_not_found from the SDK.
"""

from __future__ import annotations

import asyncio
import time

import acp
from acp.client.connection import ClientSideConnection
from acp.schema import (
    AllowedOutcome,
    ClientCapabilities,
    DeniedOutcome,
    FileSystemCapabilities,
    Implementation,
    RequestPermissionResponse,
)

from .. import hermes, settings
from ..security import redact
from .registry import Run

_STREAM_LIMIT = 16 * 1024 * 1024
_TOOL_FIELDS = ("tool_call_id", "title", "kind", "status", "raw_input", "raw_output", "content", "locations")
_APPROVAL_TIMEOUT_S = 300  # Hermes' approvals.timeout default; refreshed from config at startup


async def load_approval_timeout() -> None:
    global _APPROVAL_TIMEOUT_S
    try:
        rc, out, _ = await hermes.cli("config", "get", "approvals.timeout")
        if rc == 0:
            _APPROVAL_TIMEOUT_S = int(out.strip())
    except (ValueError, TimeoutError, OSError):
        pass


async def check_available() -> bool:
    try:
        rc, _, _ = await hermes.cli("acp", "--check", timeout=60)
        return rc == 0
    except (TimeoutError, OSError):
        return False


def _dump(model) -> dict:
    d = model.model_dump(mode="json", exclude_none=True)
    d.pop("field_meta", None)
    d.pop("session_update", None)
    return d


class _Client:
    def __init__(self, run: Run):
        self.run = run
        self._tool_started: dict[str, float] = {}

    async def session_update(self, session_id: str, update, **kwargs) -> None:
        kind = getattr(update, "session_update", None)
        run = self.run
        if kind in ("agent_thought_chunk", "agent_message_chunk"):
            text = getattr(update.content, "text", None)
            if text:
                run.emit("thought" if kind == "agent_thought_chunk" else "text", {"text": text})
        elif kind in ("tool_call", "tool_call_update"):
            d = _dump(update)
            tool = {k: d[k] for k in _TOOL_FIELDS if k in d}
            tid = tool.get("tool_call_id", "")
            if kind == "tool_call":
                self._tool_started[tid] = time.monotonic()
            elif tool.get("status") in ("completed", "failed") and tid in self._tool_started:
                tool["duration_ms"] = round((time.monotonic() - self._tool_started.pop(tid)) * 1000)
            run.emit("tool", {"phase": "start" if kind == "tool_call" else "update", **tool})
        elif kind == "usage_update":
            run.emit("usage", _dump(update))
        elif kind == "plan":
            run.emit("plan", _dump(update))
        elif kind == "session_info_update":
            run.emit("session_info", _dump(update))

    async def request_permission(self, options, session_id: str, tool_call, **kwargs) -> RequestPermissionResponse:
        run = self.run
        opts = [{"option_id": o.option_id, "name": o.name, "kind": str(getattr(o.kind, "value", o.kind))}
                for o in options]
        pending = run.add_approval(opts)
        tc = _dump(tool_call)
        run.emit("approval", {"approval_id": pending.id, "options": opts,
                              "tool_call": {k: tc[k] for k in _TOOL_FIELDS if k in tc},
                              "expires_at": time.time() + _APPROVAL_TIMEOUT_S})
        run.set_status("awaiting_approval")
        outcome = "cancelled"
        try:
            option_id = await asyncio.wait_for(asyncio.shield(pending.future), _APPROVAL_TIMEOUT_S)
            outcome = option_id
            return RequestPermissionResponse(outcome=AllowedOutcome(outcome="selected", option_id=option_id))
        except (asyncio.CancelledError, TimeoutError):
            return RequestPermissionResponse(outcome=DeniedOutcome(outcome="cancelled"))
        finally:
            run.pending.pop(pending.id, None)
            run.emit("approval_resolved", {"approval_id": pending.id, "outcome": outcome})
            if not run.finished:
                run.set_status("awaiting_approval" if run.pending else "running")


async def _drain_stderr(stream: asyncio.StreamReader, run: Run) -> None:
    while line := await stream.readline():
        run.stderr_tail.append(redact(line.decode(errors="replace").rstrip()))


async def drive(run: Run, first_prompt: str) -> None:
    run.proc = await asyncio.create_subprocess_exec(
        settings.HERMES_BIN, "acp",
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        cwd=run.cwd, env=hermes.env(), start_new_session=True, limit=_STREAM_LIMIT,
    )
    stderr_task = asyncio.create_task(_drain_stderr(run.proc.stderr, run))
    conn = ClientSideConnection(_Client(run), run.proc.stdin, run.proc.stdout)
    run.conn = conn
    try:
        init = await asyncio.wait_for(conn.initialize(
            protocol_version=acp.PROTOCOL_VERSION,
            client_capabilities=ClientCapabilities(
                fs=FileSystemCapabilities(read_text_file=False, write_text_file=False), terminal=False),
            client_info=Implementation(name="hermes-command-center", version="0.1.0"),
        ), 60)
        session = await asyncio.wait_for(conn.new_session(cwd=str(run.cwd), mcp_servers=[]), 180)
        run.session_id = session.session_id
        agent = init.agent_info
        run.emit("init", {"transport": "acp", "session_id": run.session_id,
                          "agent": {"name": agent.name, "version": agent.version} if agent else None})
        if run.model:
            await conn.set_session_model(model_id=run.model, session_id=run.session_id)
            run.emit("model", {"model": run.model})
        prompt: str | None = first_prompt
        while prompt is not None:
            run.set_status("running")
            run.emit("user", {"text": prompt})
            resp = await conn.prompt(prompt=[acp.text_block(prompt)], session_id=run.session_id)
            stop = str(getattr(resp.stop_reason, "value", resp.stop_reason))
            run.emit("turn_end", {"stop_reason": stop})
            if run.cancel_requested:
                run.finish("cancelled")
                return
            run.set_status("idle")
            prompt = await run.next_prompt()
        run.finish("closed")
    except asyncio.CancelledError:
        run.finish("cancelled")
    except Exception as e:  # noqa: BLE001 - any failure ends the run; the reason goes to the UI
        if run.cancel_requested:
            run.finish("cancelled")
        else:
            tail = " | ".join(list(run.stderr_tail)[-5:])
            run.finish("error", f"{type(e).__name__}: {e}" + (f" — stderr: {tail}" if tail else ""))
    finally:
        try:
            await asyncio.wait_for(conn.close(), 2)
        except Exception:  # noqa: BLE001
            pass
        await run.kill(grace=3.0)
        stderr_task.cancel()


async def cancel_turn(run: Run) -> None:
    """ACP session/cancel, then kill the process group if the turn hasn't ended in 5 s."""
    run.cancel_requested = True
    for p in list(run.pending.values()):
        if not p.future.done():
            p.future.cancel()
    conn = run.conn
    if conn is not None and run.session_id:
        try:
            await asyncio.wait_for(conn.cancel(session_id=run.session_id), 3)
        except Exception:  # noqa: BLE001
            pass
    run.request_close()
    for _ in range(50):
        if run.finished:
            return
        await asyncio.sleep(0.1)
    await run.kill()
