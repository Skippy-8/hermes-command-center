import pytest

from hcc import omniroute, settings


def test_reads_only_the_one_key(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("OTHER=nope\n# OMNIROUTE_API_KEY=commented\nexport OMNIROUTE_API_KEY=\"abc123\"\nLATER=x\n")
    monkeypatch.setattr(settings, "HERMES_ENV", env)
    assert omniroute.read_api_key() == "abc123"


def test_missing_key(tmp_path, monkeypatch):
    env = tmp_path / ".env"
    env.write_text("OTHER=1\n")
    monkeypatch.setattr(settings, "HERMES_ENV", env)
    assert omniroute.read_api_key() is None


def test_log_has_exactly_one_needle():
    log, at = omniroute._build_log(15_000)
    assert log.count("CRITICAL") == 1
    assert f"Log {at:05d} | node=delta-07 | status=CRITICAL" in log
    assert 45_000 < len(log) < 60_000  # ~3.45 chars/token


@pytest.mark.parametrize("bad", ["", "-m", "--yolo", "a b"])
async def test_set_default_rejects_bad_ids(bad):
    with pytest.raises(omniroute.OmniRouteError):
        await omniroute.set_default(bad)


@pytest.mark.asyncio
async def test_default_switch_backup_readback_and_restore(tmp_path, monkeypatch):
    import json
    from hcc import hermes, settings
    config = tmp_path / "config.yaml"
    original = "# keep this comment\nmodel:\n  default: retired/model\n"
    config.write_text(original)
    monkeypatch.setattr(settings, "HERMES_CONFIG", config)
    monkeypatch.setattr(settings, "HERMES_BACKUPS", tmp_path / "backups")
    monkeypatch.setattr(omniroute, "_last_previous", None)
    state = {"model": "retired/model"}
    async def models(refresh=False):
        return [{"id": "new/model"}]
    async def cli(*args, **kwargs):
        if args[:2] == ("config", "get"):
            return 0, json.dumps(state["model"]), ""
        assert args[:3] == ("config", "set", "model.default")
        state["model"] = args[3]
        config.write_text(f"# keep this comment\nmodel:\n  default: {args[3]}\n")
        return 0, "", ""
    monkeypatch.setattr(omniroute, "list_models", models)
    monkeypatch.setattr(hermes, "cli", cli)
    result = await omniroute.set_default("new/model")
    assert result["previous"] == "retired/model"
    assert result["current"] == "new/model"
    assert next((tmp_path / "backups").iterdir()).read_text() == original
    restored = await omniroute.set_default(result["previous"])
    assert restored["current"] == "retired/model"
    assert "# keep this comment" in config.read_text()
