"""Whole-app browser verification against already-running loopback services.

Run with a Python environment containing Playwright and an installed Chrome:
  python3 scripts/verify_ui.py
Real model calls and config/handoff mutations are replaced by explicit API fixtures.
Live read endpoints and browser responses are scanned for all three secret values.
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:49502"
OUT = ROOT / ".impeccable/review/final"
OUT.mkdir(parents=True, exist_ok=True)


def api(path):
    return json.load(urlopen(BASE + "/api/bridge/" + path, timeout=40))


def fingerprint():
    db = Path.home() / ".hermes/state.db"
    return {str(p.name): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (db, Path(str(db) + "-wal"), Path(str(db) + "-shm")) if p.exists()}


def secret_values():
    home = Path.home()
    values = [(ROOT / ".hcc/bridge-token").read_text().strip(),
              (home / "Library/Application Support/ai-memory/auth-token").read_text().strip()]
    for line in (home / ".hermes/.env").read_text().splitlines():
        match = re.match(r"(?:export\s+)?OMNIROUTE_API_KEY\s*=(.*)", line)
        if match:
            values.append(match[1].strip().strip("\"'"))
    assert len(values) == 3 and all(values), "Secret comparisons unavailable"
    return [v.encode() for v in values]


def main():
    before = fingerprint()
    values = secret_values()
    checks, errors, leaks = [], [], []
    responses = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        def response(res):
            if "text/event-stream" in res.headers.get("content-type", ""):
                return
            try:
                body = res.body()
            except Exception:
                return  # Aborted navigations do not have complete response bodies.
            responses.append({"url": res.url, "status": res.status})
            if any(v in body for v in values):
                leaks.append(res.url)
        page.on("response", response)
        for route, name in [("/", "mission"), ("/memory", "memory"), ("/projects", "projects"), ("/models", "models"), ("/audit", "audit")]:
            page.goto(BASE + route)
            page.wait_for_load_state("networkidle")
            page.locator(".workspace [data-slot=skeleton]").last.wait_for(state="hidden", timeout=40000) if page.locator(".workspace [data-slot=skeleton]").count() else None
            page.wait_for_timeout(250)
            assert page.locator(".workspace h1").count() == 1, route
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), route
            page.screenshot(path=str(OUT / f"{name}.png"))
            page.set_viewport_size({"width":1920,"height":1080})
            page.wait_for_timeout(250)
            page.screenshot(path=str(OUT / f"{name}-wide.png"))
            page.set_viewport_size({"width":1440,"height":900})
            page.wait_for_timeout(250)
            checks.append(f"{route}: live 1440 and 1920 layout")
        # Real installed skill preview; untrusted source is always text.
        page.locator(".skill-row").first.click()
        page.get_by_role("dialog").wait_for()
        page.wait_for_timeout(650)
        page.screenshot(path=str(OUT / "skill-preview.png"))
        assert page.get_by_role("dialog").locator("pre").inner_text()
        page.keyboard.press("Escape")
        # All five keyboard routes, and command navigation.
        for i, route in enumerate(["/", "/memory", "/projects", "/models", "/audit"], 1):
            page.keyboard.press(f"Alt+Digit{i}")
            page.wait_for_url(BASE + route)
        page.keyboard.press("Meta+k")
        page.get_by_role("dialog").wait_for()
        page.get_by_role("combobox").fill("Projects")
        page.get_by_role("option", name="Projects", exact=True).click()
        page.wait_for_url(BASE + "/projects")
        checks.append("All five keyboard routes and command navigation")
        # Open one real historical session when one exists in an allowlisted project.
        projs = api("projects")["projects"]
        session_opened = False
        for project in projs:
            data = api(f"state/sessions?project_id={project['id']}&limit=1")
            if data["sessions"]:
                page.get_by_role("button", name=project["name"] + " " + project["path"], exact=True).click()
                page.locator(".data-table tbody button").first.wait_for()
                page.locator(".data-table tbody button").first.click()
                page.get_by_role("dialog").wait_for()
                page.wait_for_timeout(650)
                page.screenshot(path=str(OUT / "session-history.png"))
                page.keyboard.press("Escape")
                session_opened = True
                break
        checks.append("Real read-only session history" if session_opened else "No available history in allowlist")
        # Exercise actual ai-memory result wrapper, never accept/cancel real handoffs.
        page.goto(BASE + "/memory")
        page.wait_for_load_state("networkidle")
        page.locator("#memory-query").fill("project")
        page.get_by_role("button", name="Search", exact=True).click()
        page.wait_for_timeout(1500)
        if page.locator(".memory-hit").count():
            page.locator(".memory-hit").first.click()
            page.wait_for_timeout(1000)
        page.screenshot(path=str(OUT / "memory-search-live.png"))
        checks.append("Live memory search response envelope")
        assert not errors, errors
        assert not leaks, "Known secret found in browser responses (values withheld)"
        browser.close()

        # Isolated synthetic model API. Never changes the user's Hermes configuration.
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width":1440,"height":900})
        page.on("pageerror", lambda e: errors.append(str(e)))
        model_state = {"default":"fixture/model-a", "posts":[]}
        models = [{"id":f"fixture/model-{s}","owned_by":"fixture","context_length":100000,"max_output_tokens":2000,"input_modalities":["text"]} for s in ("a","b")]
        def model_route(r):
            path = r.request.url.split("/api/bridge/")[-1]
            body = r.request.post_data_json if r.request.method == "POST" else None
            if r.request.method == "POST":model_state["posts"].append((path,body))
            if path == "models":data = {"models":models,"default":model_state["default"]}
            elif path == "models/default":
                previous = model_state["default"]
                model_state["default"] = body["model_id"]
                data = {"previous":previous,"current":body["model_id"],"backup_path":"~/.hermes/backups/fixture.yaml"}
            elif path == "models/ping":data = {"ok":True,"status":200,"latency_ms":123}
            else:data = {"passed":True,"checks":{"tool_called":True,"args_valid_json":True,"finding_code_correct":True,"log_number_correct":True},"prompt_tokens":15123,"completion_tokens":32,"ttfb_ms":100,"total_ms":500,"finish_reason":"tool_calls","tool_arguments":{"finding_code":"HCC-7Q2K","log_number":42},"text":None}
            r.fulfill(status=200, content_type="application/json",body=json.dumps(data))
        page.route("**/api/bridge/models**",model_route)
        page.goto(BASE + "/models")
        page.get_by_role("button", name="Ping fixture/model-b", exact=True).click()
        page.get_by_text("123 ms", exact=True).wait_for()
        page.get_by_role("button", name="Set default: fixture/model-b", exact=True).click()
        page.get_by_role("button", name="Restore previous").wait_for(state="visible")
        page.get_by_role("button", name="Restore previous").click()
        page.get_by_role("button", name="Set default: fixture/model-a", exact=True).wait_for()
        assert model_state["default"] == "fixture/model-a"
        page.get_by_role("button", name="Run tool-call test", exact=True).click()
        page.get_by_text("All checks passed", exact=True).wait_for()
        page.screenshot(path=str(OUT / "model-test-results.png"))
        assert model_state["posts"][-1][1]["target_tokens"] == 15000
        checks.append("Fixture model ping, default switch, backup evidence, restore and 15k tool test")
        page.get_by_role("link",name="Memory & Handoffs",exact=True).click()
        page.get_by_role("link",name="Models",exact=True).click()
        page.get_by_role("button",name="Restore previous").wait_for()
        assert page.title() == "Models · Hermes"
        checks.append("Model restore survives navigation and route titles stay accurate")
        # Error state and recovery, long input and empty result state.
        page.locator("#model-filter").fill("x"*300)
        page.get_by_text("No matching models", exact=True).wait_for()
        page.screenshot(path=str(OUT / "models-empty.png"))
        page.route("**/api/bridge/models",lambda r:r.fulfill(status=502,content_type="application/json",body='{"error":"omniroute","message":"Fixture upstream unavailable"}'))
        page.get_by_role("button",name="Refresh",exact=True).click()
        page.get_by_text("Fixture upstream unavailable",exact=True).wait_for()
        page.screenshot(path=str(OUT / "models-error.png"))
        page.emulate_media(reduced_motion="reduce")
        assert page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
        checks.append("Empty, upstream-error and reduced-motion states")
        # Project history fixture: real allowlisted folders currently have no sessions.
        session={"id":"fixture-session","title":"Parser verification","display_name":None,"model":"fixture/model-a","cwd":"/fixture","started_at":1792710000,"ended_at":1792710100,"last_activity_at":1792710100,"message_count":2,"tool_call_count":1,"input_tokens":1234,"output_tokens":123,"reasoning_tokens":10,"estimated_cost_usd":0.01,"git_branch":"main"}
        page.route("**/api/bridge/state/sessions?*",lambda r:r.fulfill(status=200,content_type="application/json",body=json.dumps({"sessions":[session],"hidden_by_privacy":0,"open_mode":"ro+immutable"})))
        page.route("**/api/bridge/state/sessions/fixture-session/messages?*",lambda r:r.fulfill(status=200,content_type="application/json",body=json.dumps({"session":session,"messages":[{"id":1,"role":"user","content":"Verify parser behavior","reasoning":None,"tool_name":None,"tool_calls":None},{"id":2,"role":"assistant","content":"All parser checks passed.","reasoning":"Checked the contract.","tool_name":None,"tool_calls":None}],"open_mode":"ro+immutable"})))
        page.goto(BASE+"/projects")
        page.get_by_role("button",name="Parser verification",exact=False).click()
        page.get_by_role("dialog").wait_for();page.wait_for_timeout(650)
        page.screenshot(path=str(OUT/"session-history.png"))
        assert page.get_by_text("All parser checks passed.",exact=True).count()==1
        checks.append("Fixture session history and plaintext messages")
        assert not errors, errors
        browser.close()
    assert fingerprint() == before, "Hermes database or WAL files changed during read-only verification"
    static = ROOT / "frontend/.next/static"
    for asset in static.rglob("*"):
        if asset.is_file():
            assert not any(v in asset.read_bytes() for v in values), "Secret found in client build"
    report = {"checks":checks,"responses_scanned":len(responses),"browser_errors":errors,"secret_leaks":leaks,
              "database_and_wal_unchanged":True,"fixture_mutations":model_state["posts"],"response_statuses":responses}
    (OUT / "browser-verification.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps({"checks":len(checks),"responses_scanned":len(responses),"browser_errors":errors,"database_and_wal_unchanged":True}))


if __name__ == "__main__":
    main()
