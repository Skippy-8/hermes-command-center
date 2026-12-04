import asyncio
import json
from pathlib import Path

from hcc.runs import oneshot
from hcc.runs.registry import Run, RunLimitReached, RunRegistry


def _run() -> Run:
    return Run("p", Path("/tmp"), "acp", None)


async def _collect(run: Run, after: int = 0):
    return [e async for e in run.events(after)]


async def test_replay_then_finish():
    run = _run()
    run.emit("text", {"text": "a"})
    run.emit("text", {"text": "b"})
    run.finish("closed")
    evs = await _collect(run)
    assert [e.type for e in evs] == ["text", "text", "status", "done"]
    assert [e.id for e in evs] == [1, 2, 3, 4]
    resumed = await _collect(run, after=2)
    assert [e.id for e in resumed] == [3, 4]


async def test_live_follow():
    run = _run()

    async def producer():
        await asyncio.sleep(0.01)
        run.emit("text", {"text": "x"})
        await asyncio.sleep(0.01)
        run.finish("closed")

    task = asyncio.create_task(producer())
    evs = await asyncio.wait_for(_collect(run), 2)
    await task
    assert [e.type for e in evs] == ["text", "status", "done"]


async def test_gap_when_buffer_overflowed(monkeypatch):
    from hcc import settings
    monkeypatch.setattr(settings, "RUN_EVENT_BUFFER", 3)
    run = _run()
    for i in range(6):
        run.emit("text", {"i": i})
    run.finish("closed")
    evs = await _collect(run, after=1)
    assert evs[0].type == "gap"
    assert json.loads(evs[0].data) == {"missed_from": 2, "missed_to": 5}


async def test_approval_resolution_rules():
    run = _run()
    p = run.add_approval([{"option_id": "allow_once"}, {"option_id": "deny"}])
    assert not run.resolve_approval(p.id, "allow_always")  # not offered
    assert not run.resolve_approval("nope", "deny")
    assert run.resolve_approval(p.id, "deny")
    assert await p.future == "deny"
    assert not run.resolve_approval(p.id, "deny")  # already answered


async def test_finish_cancels_pending_approvals():
    run = _run()
    p = run.add_approval([{"option_id": "deny"}])
    run.finish("cancelled")
    assert p.future.cancelled()


async def test_registry_limit():
    reg = RunRegistry(max_live=1)
    reg.add(_run())
    try:
        reg.add(_run())
        raise AssertionError("expected RunLimitReached")
    except RunLimitReached:
        pass


async def test_oneshot_translation():
    run = Run("p", Path("/tmp"), "oneshot", None)
    for obj in [
        {"type": "system", "subtype": "init", "model": "m", "session_id": "s1"},
        {"type": "text", "text": "Hel"},
        {"type": "tool_use", "name": "terminal", "tool_call_id": "c1", "input": {"command": "ls"}},
        {"type": "tool_result", "name": "terminal", "tool_call_id": "c1", "output": "a\nb", "duration_ms": 12,
         "is_error": False},
        {"type": "result", "session_id": "s1", "exit_code": 0, "result": "Hello", "input_tokens": 10},
    ]:
        oneshot.translate(run, obj)
    run.finish("closed")
    evs = await _collect(run)
    types = [e.type for e in evs]
    assert types[:6] == ["init", "text", "tool", "tool", "usage", "turn_end"]
    tool_end = json.loads(evs[3].data)
    assert tool_end == {"phase": "update", "tool_call_id": "c1", "status": "completed", "raw_output": "a\nb",
                        "duration_ms": 12}
    assert run.session_id == "s1"


async def test_large_strings_are_capped():
    run = _run()
    run.emit("tool", {"raw_output": "x" * 50_000})
    run.finish("closed")
    evs = await _collect(run)
    assert len(json.loads(evs[0].data)["raw_output"]) < 21_000
