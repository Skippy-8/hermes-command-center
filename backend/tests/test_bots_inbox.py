import pytest

from hcc import bots as bots_mod
from hcc import inbox, projects, security, settings
from hcc.bots import BotError, Bots

BLUEPRINTS = [
    {"key": "custom-reminder", "title": "Custom reminder", "category": "general", "source": "builtin",
     "plugin": None, "fields": [{"name": "what", "type": "text"},
                                {"name": "deliver", "type": "enum", "options": ["origin", "local"],
                                 "default": "origin"}]},
    {"key": "important-mail", "title": "Mail", "category": "email", "source": "builtin", "plugin": None,
     "fields": []},
]


class FakeApi:
    def __init__(self, blueprints=BLUEPRINTS):
        self.blueprints = blueprints
        self.calls = []

    async def request(self, method, path, *, json=None, timeout=20.0):
        self.calls.append((method, path, json))
        if path == "/api/cron/blueprints":
            return {"blueprints": self.blueprints}
        if path == "/api/cron/blueprints/instantiate":
            return {"id": "0123456789ab", "name": "x", "deliver": json["values"].get("deliver"), "workdir": None,
                    "system_prompt": "never forwarded"}
        if method == "PUT":
            return {"id": "0123456789ab", "workdir": json["updates"]["workdir"]}
        return {}


async def test_email_blueprints_hidden_and_delivery_local_only():
    catalog = await Bots(FakeApi()).catalog()
    assert [b["key"] for b in catalog] == ["custom-reminder"]
    deliver = catalog[0]["fields"][1]
    assert deliver["options"] == ["local", "bot-chat:default"] and deliver["default"] == "local"


async def test_instantiate_refuses_hidden_and_outbound_delivery():
    b = Bots(FakeApi())
    with pytest.raises(BotError):
        await b.instantiate("important-mail", {})
    with pytest.raises(BotError):
        await b.instantiate("custom-reminder", {"deliver": "telegram"})
    job = await b.instantiate("custom-reminder", {"what": "stretch"})
    assert job["deliver"] == "local"
    assert "system_prompt" not in job


async def test_project_slot_maps_allowlisted_id_to_path_and_workdir(monkeypatch, tmp_path):
    proj = tmp_path / "demo"
    proj.mkdir()
    monkeypatch.setattr(projects, "list_projects", lambda: [{"id": "p1", "name": "demo", "path": str(proj)}])
    monkeypatch.setattr(projects, "resolve_project", lambda pid: proj if pid == "p1" else None)
    blueprints = [{"key": "hcc-bots:repo-health", "category": "dev", "plugin": "hcc-bots", "source": "plugin",
                   "fields": [{"name": "project", "type": "enum", "options": [str(proj), "/etc"]}]}]
    api = FakeApi(blueprints)
    b = Bots(api)
    field = (await b.catalog())[0]["fields"][0]
    assert field["choices"] == [{"value": "p1", "label": "demo"}]  # "/etc" is not allowlisted: dropped
    with pytest.raises(BotError):
        await b.instantiate("hcc-bots:repo-health", {"project": "/etc"})
    job = await b.instantiate("hcc-bots:repo-health", {"project": "p1"})
    assert api.calls[-2][2]["values"]["project"] == str(proj.resolve())
    assert job["workdir"] == str(proj.resolve())


async def test_trigger_returns_immediately_and_tracks_running(monkeypatch, tmp_path):
    import asyncio

    monkeypatch.setattr(settings, "RUNTIME_DIR", tmp_path)
    monkeypatch.setattr(settings, "INBOX_LOCAL_FILE", tmp_path / "local.json")
    release = asyncio.Event()

    class SlowApi(FakeApi):
        async def request(self, method, path, *, json=None, timeout=20.0):
            if path.endswith("/trigger"):
                await release.wait()  # Hermes runs the whole job inside this request
                return {"id": "0123456789ab"}
            return {"id": "0123456789ab", "name": "Briefing"}

    b = Bots(SlowApi())
    job = await b.trigger("0123456789ab")
    assert job["firing_since"] is not None
    with pytest.raises(BotError):
        await b.trigger("0123456789ab")
    release.set()
    await asyncio.sleep(0.01)
    assert "0123456789ab" not in b.firing


async def test_job_ids_validated():
    with pytest.raises(BotError):
        await Bots(FakeApi()).job_action("../../etc", "pause")


def _write(job_dir, stem, body, title="Repo health check"):
    job_dir.mkdir(parents=True, exist_ok=True)
    (job_dir / f"{stem}.md").write_text(f"# Cron Job: {title}\n\n## Prompt\n\nsecret prompt\n\n## Response\n\n{body}\n")


def test_inbox_parses_skips_silent_and_flags_failures(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "HERMES_CRON_OUTPUT", tmp_path / "out")
    monkeypatch.setattr(settings, "RUNTIME_DIR", tmp_path / ".hcc")
    monkeypatch.setattr(settings, "INBOX_STATE_FILE", tmp_path / ".hcc" / "state.json")
    monkeypatch.setattr(settings, "INBOX_LOCAL_FILE", tmp_path / ".hcc" / "local.json")
    job = tmp_path / "out" / "0123456789ab"
    _write(job, "2026-10-23_09-00-00", "All green.")
    _write(job, "2026-10-23_10-00-00", "[SILENT]")
    _write(job, "2026-10-23_11-00-00", "[CRON_FAILURE]\nchild failed")
    (tmp_path / "out" / "not-a-job").mkdir()
    local_id = inbox.add_local("Model sweep", "table", kind="report")

    got = inbox.items()
    titles = {i["id"]: (i["title"], i["kind"]) for i in got["items"]}
    assert "cron:0123456789ab:2026-10-23_10-00-00" not in titles
    assert titles["cron:0123456789ab:2026-10-23_11-00-00"][1] == "failure"
    assert titles["cron:0123456789ab:2026-10-23_09-00-00"] == ("Repo health check", "report")
    assert all("secret prompt" not in i["body"] for i in got["items"])
    assert got["unread"] == 3

    inbox.mark(local_id, "read")
    inbox.mark("cron:0123456789ab:2026-10-23_09-00-00", "dismiss")
    got = inbox.items()
    assert got["unread"] == 1
    assert "cron:0123456789ab:2026-10-23_09-00-00" not in {i["id"] for i in got["items"]}


@pytest.mark.parametrize("bad", ["cron:../../x:y", "local:zz", "cron:0123456789ab:a/b", "x"])
def test_inbox_ids_validated(bad):
    assert not inbox.ITEM_ID.match(bad)


def test_registered_and_crawl4ai_secrets_are_redacted(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("CRAWL4AI_API_KEY=crawl-secret-123456\n")
    monkeypatch.setattr(settings, "HERMES_ENV", env)
    security.register_secret("in-memory-secret-9876")
    security._secrets._at = 0.0
    out = security.redact("a crawl-secret-123456 b in-memory-secret-9876 c")
    assert out == "a [redacted] b [redacted] c"


def test_hidden_categories_constant():
    assert "email" in bots_mod.HIDDEN_CATEGORIES
