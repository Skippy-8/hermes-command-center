"""Fallback: `hermes chat --query-file - --format stream-json`. One turn, no reasoning, no approvals.

Dangerous commands in this mode follow approvals.single_query_mode (default deny), so the UI
labels these runs as having no approval gate.
"""

from __future__ import annotations

import asyncio
import json

from .. import hermes, settings
from ..security import redact
from .registry import Run

_STREAM_LIMIT = 16 * 1024 * 1024


def translate(run: Run, obj: dict) -> None:
    """Map one stream-json line onto the same event vocabulary the ACP runner uses."""
    t = obj.get("type")
    if t == "system" and obj.get("subtype") == "init":
        run.session_id = obj.get("session_id") or run.session_id
        run.emit("init", {"transport": "oneshot", "session_id": run.session_id, "model": obj.get("model"),
                          "agent": {"name": "hermes-agent"}})
    elif t == "text":
        run.emit("text", {"text": obj.get("text", "")})
    elif t == "tool_use":
        run.emit("tool", {"phase": "start", "tool_call_id": obj.get("tool_call_id") or obj.get("name"),
                          "title": obj.get("name"), "status": "in_progress", "raw_input": obj.get("input")})
    elif t == "tool_result":
        run.emit("tool", {"phase": "update", "tool_call_id": obj.get("tool_call_id") or obj.get("name"),
                          "status": "failed" if obj.get("is_error") else "completed",
                          "raw_output": obj.get("output"), "duration_ms": obj.get("duration_ms")})
    elif t == "result":
        run.session_id = obj.get("session_id") or run.session_id
        usage = {k: v for k, v in obj.items() if k not in ("type", "result", "text")}
        run.emit("usage", usage)
        run.emit("turn_end", {"stop_reason": "end_turn" if obj.get("exit_code", 0) == 0 else "error",
                              "exit_code": obj.get("exit_code")})


async def drive(run: Run, prompt: str) -> None:
    args = ["chat", "--query-file", "-", "--format", "stream-json", "--in", str(run.cwd)]
    if run.model:
        args += ["-m", run.model]
    run.proc = await asyncio.create_subprocess_exec(
        settings.HERMES_BIN, *args,
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        cwd=run.cwd, env=hermes.env(), start_new_session=True, limit=_STREAM_LIMIT,
    )

    async def drain_stderr():
        while line := await run.proc.stderr.readline():
            run.stderr_tail.append(redact(line.decode(errors="replace").rstrip()))

    stderr_task = asyncio.create_task(drain_stderr())
    try:
        run.proc.stdin.write(prompt.encode())
        await run.proc.stdin.drain()
        run.proc.stdin.close()
        run.set_status("running")
        run.emit("user", {"text": prompt})
        while line := await run.proc.stdout.readline():
            try:
                obj = json.loads(line)
            except ValueError:
                continue
            if isinstance(obj, dict):
                translate(run, obj)
        rc = await run.proc.wait()
        if run.cancel_requested:
            run.finish("cancelled")
        elif rc == 0:
            run.finish("closed")
        else:
            tail = " | ".join(list(run.stderr_tail)[-5:])
            run.finish("error", f"hermes exited {rc}" + (f" — stderr: {tail}" if tail else ""))
    except asyncio.CancelledError:
        run.finish("cancelled")
    except Exception as e:  # noqa: BLE001
        run.finish("error", f"{type(e).__name__}: {e}")
    finally:
        await run.kill(grace=3.0)
        stderr_task.cancel()


async def cancel(run: Run) -> None:
    run.cancel_requested = True
    await run.kill()
