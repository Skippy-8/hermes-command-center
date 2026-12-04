"""FastAPI app. Bound to 127.0.0.1:49500 only; every request passes security.RequestGate."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator
from sse_starlette.sse import EventSourceResponse

from . import audit, claude_archive, guard, inbox, memory, omniroute, projects, settings, skills, statedb
from .bots import BotError, Bots
from .hermes_api import HermesApi, HermesApiError
from .runs import acp_runner, oneshot
from .runs.registry import Run, RunLimitReached, RunRegistry
from .security import RequestGate, mint_bridge_token, redact

log = logging.getLogger("hcc")


class RedactedJSON(JSONResponse):
    """Last line of defense: no known secret value survives into a response body."""

    def render(self, content) -> bytes:
        return redact(super().render(content).decode()).encode()


def _model_id(v: str | None) -> str | None:
    if v is not None and (not v or v.startswith("-") or any(c.isspace() for c in v) or len(v) > 200):
        raise ValueError("invalid model id")
    return v


class RunStart(BaseModel):
    project_id: str = Field(min_length=1, max_length=64)
    prompt: str = Field(min_length=1, max_length=100_000)
    model: str | None = None
    transport: Literal["auto", "acp", "oneshot"] = "auto"
    _check_model = field_validator("model")(classmethod(lambda cls, v: _model_id(v)))


class FollowUp(BaseModel):
    prompt: str = Field(min_length=1, max_length=100_000)


class ApprovalAnswer(BaseModel):
    option_id: str = Field(min_length=1, max_length=64)


class Scope(BaseModel):
    workspace: str
    project: str


class MemoryQuery(BaseModel):
    query: str = Field(min_length=1, max_length=4000)
    scopes: list[Scope] = []
    global_: bool = Field(False, alias="global")
    limit: int = Field(20, ge=1, le=100)


class PageRef(Scope):
    path: str = Field(min_length=1, max_length=1000)


class ModelRef(BaseModel):
    model_id: str
    _check = field_validator("model_id")(classmethod(lambda cls, v: _model_id(v)))


class ToolTest(ModelRef):
    target_tokens: int = Field(15_000, ge=1_000, le=120_000)


class ArchiveImport(BaseModel):
    archive_ids: list[str] | None = Field(default=None, max_length=5000)


class BotInstantiate(BaseModel):
    blueprint: str = Field(min_length=1, max_length=140)
    values: dict[str, str | int | float | bool] = Field(default_factory=dict, max_length=20)


def create_app(token: str) -> FastAPI:
    registry = RunRegistry()
    state = {"acp_available": False}
    hermes_api = HermesApi()
    bots = Bots(hermes_api)
    background: set[asyncio.Task] = set()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        state["acp_available"] = await acp_runner.check_available()
        await acp_runner.load_approval_timeout()
        log.info("ACP available: %s", state["acp_available"])
        yield
        await registry.shutdown()
        await hermes_api.stop()

    app = FastAPI(title="Hermes Command Center bridge", lifespan=lifespan, default_response_class=RedactedJSON,
                  docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(guard.PathDenied)
    async def _denied(_: Request, e: guard.PathDenied):
        log.warning("path denied by rule %s", e.rule)
        return RedactedJSON({"error": "path_denied", "rule": e.rule}, status_code=403)

    @app.exception_handler(memory.MemoryServiceError)
    async def _mem(_: Request, e: memory.MemoryServiceError):
        return RedactedJSON({"error": "ai_memory", "message": str(e)}, status_code=e.status)

    @app.exception_handler(omniroute.OmniRouteError)
    async def _omni(_: Request, e: omniroute.OmniRouteError):
        return RedactedJSON({"error": "omniroute", "message": str(e)}, status_code=e.status)

    @app.exception_handler(HermesApiError)
    async def _hermes_api(_: Request, e: HermesApiError):
        return RedactedJSON({"error": "hermes_api", "message": str(e)}, status_code=e.status)

    @app.exception_handler(BotError)
    async def _bot(_: Request, e: BotError):
        return RedactedJSON({"error": "bots", "message": str(e)}, status_code=e.status)

    @app.exception_handler(Exception)
    async def _internal(_: Request, e: Exception):
        log.exception("unhandled error")
        return RedactedJSON({"error": "internal"}, status_code=500)

    # --- meta ---------------------------------------------------------------------------

    @app.get("/health")
    async def health():
        return {"ok": True, "acp_available": state["acp_available"], "live_runs": len(registry.live())}

    @app.get("/projects")
    async def list_projects():
        return {"projects": projects.list_projects()}

    # --- state.db (read-only) -------------------------------------------------------------

    @app.get("/state/status")
    async def state_status():
        return await asyncio.to_thread(statedb.status)

    @app.get("/state/sessions")
    async def state_sessions(limit: int = 50, project_id: str | None = None):
        cwd = projects.resolve_project(project_id) if project_id else None
        if project_id and cwd is None:
            raise HTTPException(404, "unknown project")
        return await asyncio.to_thread(statedb.list_sessions, max(1, min(limit, 500)), project_cwd=cwd)

    @app.get("/state/sessions/{session_id}/messages")
    async def state_messages(session_id: str, limit: int = 500):
        found = await asyncio.to_thread(statedb.session_messages, session_id, max(1, min(limit, 5000)))
        if found is None:
            raise HTTPException(404, "session not found")
        return found

    # --- ai-memory ------------------------------------------------------------------------

    @app.get("/memory/projects")
    async def memory_projects():
        return {"projects": await memory.projects()}

    @app.get("/memory/handoffs")
    async def memory_handoffs(limit: int = 50):
        return await memory.list_handoffs(max(1, min(limit, 200)))

    @app.post("/memory/handoffs/{handoff_id}/accept")
    async def memory_accept(handoff_id: str, scope: Scope):
        return {"result": await memory.accept_handoff(handoff_id, scope.workspace, scope.project)}

    @app.post("/memory/handoffs/{handoff_id}/cancel")
    async def memory_cancel(handoff_id: str, scope: Scope):
        return {"result": await memory.cancel_handoff(handoff_id, scope.workspace, scope.project)}

    @app.post("/memory/query")
    async def memory_query(q: MemoryQuery):
        scopes = [s.model_dump() for s in q.scopes]
        return {"result": await memory.query(q.query, scopes, q.global_, q.limit)}

    @app.post("/memory/page")
    async def memory_page(ref: PageRef):
        return {"result": await memory.read_page(ref.path, ref.workspace, ref.project)}

    # --- OmniRoute ------------------------------------------------------------------------

    @app.get("/models")
    async def models(refresh: bool = False):
        listed, default = await asyncio.gather(omniroute.list_models(refresh), omniroute.get_default())
        return {"models": listed, "default": default}

    @app.post("/models/ping")
    async def models_ping(ref: ModelRef):
        return await omniroute.ping(ref.model_id)

    @app.post("/models/default")
    async def models_default(ref: ModelRef):
        return await omniroute.set_default(ref.model_id)

    @app.post("/models/tool-test")
    async def models_tool_test(t: ToolTest):
        return await omniroute.tool_test(t.model_id, t.target_tokens)

    # --- bots (Hermes Automation Blueprints + cron) and the inbox ---------------------------

    @app.get("/bots")
    async def bots_overview():
        return await bots.overview()

    @app.post("/bots/instantiate", status_code=201)
    async def bots_instantiate(body: BotInstantiate):
        return await bots.instantiate(body.blueprint, body.values)

    @app.post("/bots/jobs/{job_id}/{action}")
    async def bots_job_action(job_id: str, action: Literal["pause", "resume", "trigger", "delete"]):
        return {"job": await bots.job_action(job_id, action)}

    @app.get("/bots/jobs/{job_id}/runs")
    async def bots_job_runs(job_id: str, limit: int = 20):
        return {"runs": await bots.runs(job_id, max(1, min(limit, 100)))}

    @app.post("/bots/native/model-sweep", status_code=202)
    async def bots_model_sweep():
        if bots.sweep_running:
            raise HTTPException(409, "a model sweep is already running")
        task = asyncio.create_task(bots.model_sweep())
        background.add(task)
        task.add_done_callback(background.discard)
        return {"started": True}

    @app.get("/inbox")
    async def inbox_items(limit: int = 100):
        return await asyncio.to_thread(inbox.items, max(1, min(limit, 300)))

    @app.post("/inbox/{item_id}/{action}")
    async def inbox_mark(item_id: str, action: Literal["read", "dismiss"]):
        if not inbox.ITEM_ID.match(item_id):
            raise HTTPException(404, "inbox item not found")
        await asyncio.to_thread(inbox.mark, item_id, action)
        return {"ok": True}

    # --- installed skills and boundary evidence (fixed targets, read-only) -----------------

    @app.get("/skills")
    async def skill_catalog():
        return await asyncio.to_thread(skills.catalog)

    @app.get("/skills/{skill_id}")
    async def skill_preview(skill_id: str):
        found = await asyncio.to_thread(skills.preview, skill_id)
        if found is None:
            raise HTTPException(404, "skill not found")
        return found

    # --- Claude Code archive (source JSONL remains untouched) ----------------------------

    @app.get("/archive/claude-code/scan")
    async def claude_code_scan():
        return await asyncio.to_thread(claude_archive.scan)

    @app.post("/archive/claude-code/import")
    async def claude_code_import(body: ArchiveImport):
        return await asyncio.to_thread(claude_archive.import_sessions, body.archive_ids)

    @app.get("/archive/claude-code/sessions")
    async def claude_code_sessions(project_path: str | None = None):
        return await asyncio.to_thread(claude_archive.sessions, project_path)

    @app.get("/archive/claude-code/sessions/{archive_id}")
    async def claude_code_session(archive_id: str):
        found = await asyncio.to_thread(claude_archive.session, archive_id)
        if found is None:
            raise HTTPException(404, "imported session not found")
        return found

    @app.get("/audit")
    async def privacy_audit():
        return await asyncio.to_thread(audit.inspect, token)

    # --- runs -----------------------------------------------------------------------------

    def _run_or_404(run_id: str) -> Run:
        run = registry.get(run_id)
        if run is None:
            raise HTTPException(404, "run not found")
        return run

    @app.post("/runs", status_code=201)
    async def start_run(body: RunStart):
        cwd = projects.resolve_project(body.project_id)
        if cwd is None:
            raise HTTPException(404, "unknown project")
        cwd = guard.resolve(cwd)  # re-check at use time
        transport = body.transport
        if transport == "auto":
            transport = "acp" if state["acp_available"] else "oneshot"
        elif transport == "acp" and not state["acp_available"]:
            raise HTTPException(409, "ACP is unavailable (hermes acp --check failed)")
        run = Run(body.project_id, cwd, transport, body.model)
        try:
            registry.add(run)
        except RunLimitReached:
            raise HTTPException(429, f"at most {registry.max_live} live runs") from None
        driver = acp_runner.drive if transport == "acp" else oneshot.drive
        run.task = asyncio.create_task(driver(run, body.prompt))
        return run.summary()

    @app.get("/runs")
    async def list_runs():
        return {"runs": [r.summary() for r in sorted(registry.runs.values(), key=lambda r: -r.created_at)]}

    @app.get("/runs/{run_id}")
    async def get_run(run_id: str):
        return _run_or_404(run_id).summary()

    @app.get("/runs/{run_id}/events")
    async def run_events(run_id: str, request: Request, after: int = 0):
        run = _run_or_404(run_id)
        last = request.headers.get("last-event-id")
        start = int(last) if last and last.isdigit() else max(after, 0)

        async def gen():
            async for e in run.events(start):
                if await request.is_disconnected():
                    return
                yield {"id": str(e.id) if e.id else None, "event": e.type, "data": e.data}

        return EventSourceResponse(gen(), ping=15, headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    @app.post("/runs/{run_id}/messages", status_code=202)
    async def follow_up(run_id: str, body: FollowUp):
        run = _run_or_404(run_id)
        if run.transport != "acp" or run.finished:
            raise HTTPException(409, "run does not accept follow-up prompts")
        run.queue_prompt(body.prompt)
        return run.summary()

    @app.post("/runs/{run_id}/approvals/{approval_id}")
    async def answer_approval(run_id: str, approval_id: str, body: ApprovalAnswer):
        run = _run_or_404(run_id)
        if not run.resolve_approval(approval_id, body.option_id):
            raise HTTPException(409, "approval not pending, or option not offered")
        return run.summary()

    @app.post("/runs/{run_id}/cancel", status_code=202)
    async def cancel_run(run_id: str):
        run = _run_or_404(run_id)
        if not run.finished:
            await (acp_runner.cancel_turn(run) if run.transport == "acp" else oneshot.cancel(run))
        return run.summary()

    @app.post("/runs/{run_id}/close", status_code=202)
    async def close_run(run_id: str):
        run = _run_or_404(run_id)
        if run.transport == "acp" and not run.finished:
            run.request_close()
        return run.summary()

    return app


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    app = RequestGate(create_app(token := mint_bridge_token()), token)
    uvicorn.run(app, host=settings.BIND_HOST, port=settings.BIND_PORT, server_header=False,
                proxy_headers=False, access_log=True, log_level="info")


if __name__ == "__main__":
    main()
