"""OmniRoute: model list, ping, default-model switch, and the long-context tool-call test.

OMNIROUTE_API_KEY is read from ~/.hermes/.env by a parser that looks for that one key and
skips every other line unread. The key is only ever put in an outbound Authorization header.
"""

from __future__ import annotations

import asyncio
import json
import shutil
import time
from datetime import datetime
from typing import Any

import httpx

from . import hermes, settings
from .envfile import read_env_key
from .security import redact

_KEY_NAME = "OMNIROUTE_API_KEY"
_MODELS_TTL = 30.0
_models_cache: tuple[float, list[dict]] | None = None
_switch_lock = asyncio.Lock()
_last_previous: str | None = None  # lets "restore" target a model the live list no longer has


class OmniRouteError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def read_api_key() -> str | None:
    return read_env_key(_KEY_NAME)


def _client(timeout: float = 15.0) -> httpx.AsyncClient:
    key = read_api_key()
    if not key:
        raise OmniRouteError(f"{_KEY_NAME} is not set in ~/.hermes/.env", 503)
    return httpx.AsyncClient(base_url=settings.OMNIROUTE_URL, headers={"Authorization": f"Bearer {key}"},
                             timeout=httpx.Timeout(timeout, connect=3.0))


def _upstream_error(r: httpx.Response) -> OmniRouteError:
    return OmniRouteError(f"OmniRoute returned {r.status_code}: {redact(r.text[:300])}")


async def list_models(refresh: bool = False) -> list[dict]:
    global _models_cache
    if not refresh and _models_cache and time.monotonic() - _models_cache[0] < _MODELS_TTL:
        return _models_cache[1]
    async with _client() as c:
        r = await c.get("/v1/models")
    if r.status_code != 200:
        raise _upstream_error(r)
    models = [
        {k: m.get(k) for k in ("id", "owned_by", "context_length", "max_output_tokens", "input_modalities")}
        for m in r.json().get("data", [])
    ]
    _models_cache = (time.monotonic(), models)
    return models


async def get_default() -> str | None:
    rc, out, _ = await hermes.cli("config", "get", "model.default", "--json")
    if rc != 0:
        return None
    try:
        return json.loads(out)
    except ValueError:
        return out.strip() or None


async def ping(model_id: str) -> dict:
    body = {"model": model_id, "messages": [{"role": "user", "content": "ping"}], "max_tokens": 1}
    t0 = time.perf_counter()
    try:
        async with _client(timeout=30.0) as c:
            r = await c.post("/v1/chat/completions", json=body)
    except httpx.HTTPError as e:
        return {"model_id": model_id, "ok": False, "latency_ms": None, "error": type(e).__name__}
    ms = round((time.perf_counter() - t0) * 1000)
    if r.status_code != 200:
        return {"model_id": model_id, "ok": False, "latency_ms": ms, "status": r.status_code,
                "error": redact(r.text[:300])}
    return {"model_id": model_id, "ok": True, "latency_ms": ms, "status": 200}


async def set_default(model_id: str) -> dict:
    """Back up config.yaml, then `hermes config set model.default` (keeps comments), then read back."""
    global _last_previous
    if not model_id or model_id.startswith("-") or any(ch.isspace() for ch in model_id):
        raise OmniRouteError("invalid model id", 400)
    async with _switch_lock:
        known = {m["id"] for m in await list_models()}
        if model_id not in known and model_id != _last_previous:
            known = {m["id"] for m in await list_models(refresh=True)}
            if model_id not in known:
                raise OmniRouteError("model id is not in OmniRoute's /v1/models list", 400)
        previous = await get_default()
        settings.HERMES_BACKUPS.mkdir(exist_ok=True)
        backup = settings.HERMES_BACKUPS / f"config.yaml.hcc.{datetime.now():%Y%m%d-%H%M%S-%f}"
        shutil.copy2(settings.HERMES_CONFIG, backup)
        rc, _, err = await hermes.cli("config", "set", "model.default", model_id)
        if rc != 0:
            raise OmniRouteError(f"hermes config set failed (exit {rc}): {redact(err.strip()[-300:])}", 500)
        current = await get_default()
        if current != model_id:
            raise OmniRouteError(f"read-back mismatch (got {current!r}); backup kept at {backup}", 500)
        _last_previous = previous
    home = str(settings.HOME)
    return {"previous": previous, "current": current, "backup_path": str(backup).replace(home, "~", 1)}


# --- long-context tool-call test -------------------------------------------------------------

_NEEDLE_CODE = "HCC-7Q2K"
_TOOL = {
    "type": "function",
    "function": {
        "name": "record_finding",
        "description": "Record the single CRITICAL log entry.",
        "parameters": {
            "type": "object",
            "properties": {
                "finding_code": {"type": "string", "description": "The entry's finding_code value."},
                "log_number": {"type": "integer", "description": "The entry's log number."},
            },
            "required": ["finding_code", "log_number"],
            "additionalProperties": False,
        },
    },
}


def _build_log(target_tokens: int) -> tuple[str, int]:
    """Deterministic filler of roughly `target_tokens` (about 3.45 chars/token for this text, measured) with one needle in the middle."""
    nodes = ("alpha", "bravo", "charlie", "delta", "echo", "foxtrot")
    line = "Log {n:05d} | node={node}-{k:02d} | status=ok | latency={lat}ms | note=routine heartbeat within tolerance\n"
    approx_len = len(line.format(n=0, node="charlie", k=0, lat=100))
    count = max(10, int(target_tokens * 3.45) // approx_len)
    needle_at = count // 2
    out = []
    for n in range(1, count + 1):
        if n == needle_at:
            out.append(f"Log {n:05d} | node=delta-07 | status=CRITICAL | finding_code={_NEEDLE_CODE} | note=disk controller fault\n")
        else:
            out.append(line.format(n=n, node=nodes[n % 6], k=n % 17, lat=40 + (n * 37) % 160))
    return "".join(out), needle_at


async def tool_test(model_id: str, target_tokens: int = 15_000) -> dict:
    log, needle_at = _build_log(target_tokens)
    body = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": "You are a log auditor. Use the provided tool to report findings."},
            {"role": "user", "content": f"{log}\nExactly one entry above has status=CRITICAL. "
                                        "Call record_finding with its finding_code and log number."},
        ],
        "tools": [_TOOL],
        # "auto", as Hermes sends it; thinking-mode models reject a forced function choice.
        "tool_choice": "auto",
        "max_tokens": 256,
        "temperature": 0,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    t0 = time.perf_counter()
    ttfb_ms: int | None = None
    name, args_text, usage, finish, content = None, "", None, None, ""
    try:
        async with _client(timeout=180.0) as c, c.stream("POST", "/v1/chat/completions", json=body) as r:
            if r.status_code != 200:
                await r.aread()
                raise _upstream_error(r)
            async for line in r.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                if ttfb_ms is None:
                    ttfb_ms = round((time.perf_counter() - t0) * 1000)
                chunk = json.loads(data)
                usage = chunk.get("usage") or usage
                for choice in chunk.get("choices") or []:
                    delta = choice.get("delta") or {}
                    content += delta.get("content") or ""
                    for tc in delta.get("tool_calls") or []:
                        fn = tc.get("function") or {}
                        name = fn.get("name") or name
                        args_text += fn.get("arguments") or ""
                    finish = choice.get("finish_reason") or finish
    except httpx.HTTPError as e:
        raise OmniRouteError(f"request failed: {type(e).__name__}")
    total_ms = round((time.perf_counter() - t0) * 1000)

    checks: dict[str, Any] = {"tool_called": name == "record_finding", "args_valid_json": False,
                              "finding_code_correct": False, "log_number_correct": False}
    parsed = None
    try:
        parsed = json.loads(args_text) if args_text else None
        checks["args_valid_json"] = isinstance(parsed, dict)
    except ValueError:
        pass
    if isinstance(parsed, dict):
        checks["finding_code_correct"] = parsed.get("finding_code") == _NEEDLE_CODE
        checks["log_number_correct"] = parsed.get("log_number") == needle_at
    return {
        "model_id": model_id,
        "passed": all(checks.values()),
        "checks": checks,
        "target_tokens": target_tokens,
        "prompt_tokens": (usage or {}).get("prompt_tokens"),
        "completion_tokens": (usage or {}).get("completion_tokens"),
        "ttfb_ms": ttfb_ms,
        "total_ms": total_ms,
        "finish_reason": finish,
        "tool_arguments": parsed if parsed is not None else redact(args_text[:500]),
        "text": redact(content[:500]) or None,
    }
