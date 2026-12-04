"""ai-memory client. REST /api/v1 for reads, MCP JSON-RPC (POST /mcp) for handoffs and queries.

The bearer token is read from its file on every call and never leaves this module.
This bridge is a static MCP client, so every project-scoped call names workspace + project.
"""

from __future__ import annotations

import asyncio
import itertools
import json
from typing import Any

import httpx

from . import settings

_ids = itertools.count(1)


class MemoryServiceError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def read_token() -> str:
    return settings.AI_MEMORY_TOKEN_FILE.read_text().strip()


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(
        base_url=settings.AI_MEMORY_URL,
        headers={"Authorization": f"Bearer {read_token()}"},
        timeout=httpx.Timeout(30.0, connect=3.0),
    )


async def projects() -> list[dict]:
    async with _client() as c:
        r = await c.get("/api/v1/projects")
    if r.status_code != 200:
        raise MemoryServiceError(f"ai-memory /api/v1/projects returned {r.status_code}")
    return r.json()


async def call_tool(name: str, arguments: dict[str, Any]) -> Any:
    payload = {"jsonrpc": "2.0", "id": next(_ids), "method": "tools/call",
               "params": {"name": name, "arguments": {k: v for k, v in arguments.items() if v is not None}}}
    async with _client() as c:
        r = await c.post("/mcp", json=payload, headers={"Accept": "application/json, text/event-stream"})
    if r.status_code != 200:
        raise MemoryServiceError(f"ai-memory /mcp returned {r.status_code}")
    body = r.json()
    if "error" in body:
        # -32602 is how ai-memory reports "not found / not visible".
        status = 404 if body["error"].get("code") == -32602 else 502
        raise MemoryServiceError(str(body["error"].get("message", "MCP error")), status)
    result = body.get("result") or {}
    text = "".join(b.get("text", "") for b in result.get("content", []) if b.get("type") == "text")
    if result.get("isError"):
        raise MemoryServiceError(text or "MCP tool error")
    try:
        return json.loads(text)
    except ValueError:
        return {"text": text}


async def list_handoffs(limit: int = 50) -> dict:
    """Open handoffs across every project ai-memory knows about."""
    projs = await projects()

    async def one(p):
        try:
            res = await call_tool("memory_handoff_list", {"workspace": p["workspace_name"],
                                                          "project": p["project_name"], "limit": limit})
            return p, res.get("handoffs", []), None
        except MemoryServiceError as e:
            return p, [], str(e)

    results = await asyncio.gather(*(one(p) for p in projs))
    handoffs, errors = [], []
    for p, items, err in results:
        if err:
            errors.append({"workspace": p["workspace_name"], "project": p["project_name"], "error": err})
        for h in items:
            handoffs.append({**h, "workspace": p["workspace_name"], "project": p["project_name"]})
    handoffs.sort(key=lambda h: h.get("created_at") or "", reverse=True)
    return {"handoffs": handoffs, "errors": errors}


async def accept_handoff(handoff_id: str, workspace: str, project: str) -> Any:
    return await call_tool("memory_handoff_accept", {"handoff_id": handoff_id, "workspace": workspace, "project": project})


async def cancel_handoff(handoff_id: str, workspace: str, project: str) -> Any:
    return await call_tool("memory_handoff_cancel", {"handoff_id": handoff_id, "workspace": workspace, "project": project})


async def query(q: str, scopes: list[dict] | None = None, global_: bool = False, limit: int = 20) -> Any:
    args: dict[str, Any] = {"query": q, "limit": limit}
    if global_:
        args["global"] = True
    elif scopes:
        args["scopes"] = scopes
    return await call_tool("memory_query", args)


async def read_page(path: str, workspace: str, project: str) -> Any:
    return await call_tool("memory_read_page", {"path": path, "workspace": workspace, "project": project})
