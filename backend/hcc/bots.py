"""Bots: Hermes Automation Blueprints, the cron jobs made from them, and bridge-native bots.

Policy enforced here, server-side:
- reach is local + web: email blueprints are hidden and can't be instantiated;
- delivery is local or the local bot chat, never an outbound platform;
- a `project` slot only accepts allowlisted folders, which also become the job's workdir.
"""

from __future__ import annotations

import asyncio
import re
import time
from typing import Any

from . import guard, inbox, omniroute, projects
from .hermes_api import HermesApi, HermesApiError

HIDDEN_CATEGORIES = frozenset({"email"})
DELIVER_OPTIONS = ("local", "bot-chat:default")
JOB_ID = re.compile(r"^[a-f0-9]{12}$")
_JOB_FIELDS = ("id", "name", "prompt", "schedule_display", "enabled", "state", "paused_reason", "created_at",
               "next_run_at", "last_run_at", "last_status", "last_error", "failure_streak", "deliver",
               "workdir", "model")
_RUN_FIELDS = ("id", "title", "started_at", "ended_at", "end_reason", "model", "message_count",
               "tool_call_count", "input_tokens", "output_tokens", "is_active", "preview")


class BotError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _shape_blueprint(b: dict) -> dict:
    fields = []
    for f in b.get("fields", []):
        f = dict(f)
        if f.get("name") == "deliver":
            f["options"] = list(DELIVER_OPTIONS)
            f["default"] = "local"
        if f.get("name") == "project" and b.get("plugin") == "hcc-bots":
            # Show allowlisted names; the bridge maps names back to the plugin's real paths.
            by_path = {str(projects.resolve_project(p["id"])): p for p in projects.list_projects()}
            f["choices"] = [{"value": by_path[o]["id"], "label": by_path[o]["name"]}
                            for o in f.get("options", []) if o in by_path]
            f["options"] = [c["value"] for c in f["choices"]]
            f["default"] = f["options"][0] if f["options"] else None
        fields.append(f)
    return {k: b.get(k) for k in ("key", "title", "description", "category", "tags", "source", "plugin",
                                   "scheduleHuman")} | {"fields": fields}


def _shape_job(j: dict) -> dict:
    out = {k: j.get(k) for k in _JOB_FIELDS}
    if out["workdir"] and not guard.is_allowed(out["workdir"]):
        out["workdir"] = "[hidden by privacy boundary]"
    if isinstance(out["prompt"], str) and len(out["prompt"]) > 2000:
        out["prompt"] = out["prompt"][:2000] + "…"
    return out


class Bots:
    def __init__(self, api: HermesApi):
        self.api = api
        self.sweep_running = False
        # Hermes runs a triggered job inside the trigger request itself, so the bridge fires it in
        # the background and remembers which jobs it is waiting on (truthful "running" state).
        self.firing: dict[str, float] = {}
        self._tasks: set[asyncio.Task] = set()

    async def catalog(self) -> list[dict]:
        data = await self.api.request("GET", "/api/cron/blueprints")
        return [_shape_blueprint(b) for b in data.get("blueprints", [])
                if b.get("category") not in HIDDEN_CATEGORIES]

    async def jobs(self) -> list[dict]:
        data = await self.api.request("GET", "/api/cron/jobs")
        return [_shape_job(j) | {"firing_since": self.firing.get(j.get("id"))} for j in (data or [])]

    async def _active_run(self, job_id: str) -> dict | None:
        """The job's in-flight run as Hermes reports it, whoever started it (scheduler or bridge)."""
        try:
            latest = await self.runs(job_id, limit=1)
        except (HermesApiError, BotError):
            return None
        run = latest[0] if latest else None
        if not run or not run.get("is_active"):
            return None
        return {"id": run["id"], "started_at": run["started_at"], "tool_call_count": run["tool_call_count"] or 0}

    async def overview(self) -> dict:
        try:
            catalog, jobs = await asyncio.gather(self.catalog(), self.jobs())
        except HermesApiError as e:
            return {"available": False, "error": str(e), "blueprints": [], "jobs": [],
                    "native": self.native()}
        active = await asyncio.gather(*(self._active_run(j["id"]) for j in jobs))
        for job, run in zip(jobs, active):
            job["active_run"] = run
        return {"available": True, "error": None, "blueprints": catalog, "jobs": jobs, "native": self.native()}

    def native(self) -> list[dict]:
        return [{"key": "model-sweep", "title": "Model sweep",
                 "description": "Pings the default model and the auto routes, then runs the 15k-token "
                                "tool-call test on the default. Results go to the inbox.",
                 "running": self.sweep_running}]

    async def instantiate(self, key: str, values: dict[str, Any]) -> dict:
        blueprint = next((b for b in await self.catalog() if b["key"] == key), None)
        if blueprint is None:
            raise BotError("unknown or unavailable blueprint", 404)
        values = {k: v for k, v in values.items() if isinstance(v, (str, int, float, bool))}
        if values.get("deliver", "local") not in DELIVER_OPTIONS:
            raise BotError("delivery must be local or the local bot chat")
        values.setdefault("deliver", "local")
        workdir = None
        if any(f["name"] == "project" for f in blueprint["fields"]):
            project_id = str(values.get("project", ""))
            path = projects.resolve_project(project_id)
            if path is None:
                raise BotError("project must be one of the allowlisted projects")
            workdir = str(guard.resolve(path))
            values["project"] = workdir
        job = await self.api.request("POST", "/api/cron/blueprints/instantiate",
                                     json={"blueprint": key, "values": values})
        if workdir and job.get("id"):
            job = await self.api.request("PUT", f"/api/cron/jobs/{job['id']}", json={"updates": {"workdir": workdir}})
        return _shape_job(job)

    async def job_action(self, job_id: str, action: str) -> dict | None:
        if not JOB_ID.match(job_id):
            raise BotError("invalid job id", 404)
        if action == "delete":
            await self.api.request("DELETE", f"/api/cron/jobs/{job_id}")
            return None
        if action == "trigger":
            return await self.trigger(job_id)
        return _shape_job(await self.api.request("POST", f"/api/cron/jobs/{job_id}/{action}"))

    async def trigger(self, job_id: str) -> dict:
        if job_id in self.firing:
            raise BotError("this bot is already running", 409)
        job = await self.api.request("GET", f"/api/cron/jobs/{job_id}")
        self.firing[job_id] = time.time()

        async def fire():
            try:
                await self.api.request("POST", f"/api/cron/jobs/{job_id}/trigger", timeout=1800)
            except HermesApiError as e:
                if e.status != 409:  # 409 = Hermes' own scheduler already claimed this run
                    inbox.add_local(job.get("name") or "Scheduled bot", f"Run now failed: {e}", kind="failure")
            finally:
                self.firing.pop(job_id, None)

        task = asyncio.create_task(fire())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return _shape_job(job) | {"firing_since": self.firing[job_id]}

    async def runs(self, job_id: str, limit: int = 20) -> list[dict]:
        if not JOB_ID.match(job_id):
            raise BotError("invalid job id", 404)
        data = await self.api.request("GET", f"/api/cron/jobs/{job_id}/runs?limit={limit}")
        return [{k: r.get(k) for k in _RUN_FIELDS} for r in (data or {}).get("runs", [])]

    async def model_sweep(self) -> None:
        """Bridge-native bot: no LLM agent, only measurements. Writes one inbox item."""
        if self.sweep_running:
            raise BotError("a model sweep is already running", 409)
        self.sweep_running = True
        started = time.time()
        try:
            listed = await omniroute.list_models()
            default = await omniroute.get_default()
            targets = [default] if default else []
            targets += [m["id"] for m in listed if m["id"].startswith("auto/best-")][:6]
            pings = await asyncio.gather(*(omniroute.ping(t) for t in targets))
            test = await omniroute.tool_test(default) if default else None
            lines = ["| Model | Ping | Latency |", "|---|---|---|"]
            for p in pings:
                lines.append(f"| `{p['model_id']}` | {'ok' if p['ok'] else 'failed'} | "
                             f"{p['latency_ms'] if p['latency_ms'] is not None else '—'} ms |")
            if test:
                checks = ", ".join(f"{k.replace('_', ' ')}: {'pass' if v else 'fail'}"
                                   for k, v in test["checks"].items())
                tokens = f"{test['prompt_tokens']:,}" if test["prompt_tokens"] is not None else "unreported"
                lines += ["", f"**Tool-call test on `{default}`: {'passed' if test['passed'] else 'FAILED'}**", "",
                          f"{tokens} prompt tokens, first byte {test['ttfb_ms']} ms, "
                          f"total {test['total_ms']} ms. Checks: {checks}."]
            failed = [p for p in pings if not p["ok"]] or (test is not None and not test["passed"])
            inbox.add_local("Model sweep", "\n".join(lines), kind="failure" if failed else "report",
                            at=started)
        except Exception as e:  # noqa: BLE001 - the failure itself is the report
            inbox.add_local("Model sweep", f"The sweep could not finish: {e}", kind="failure", at=started)
        finally:
            self.sweep_running = False
