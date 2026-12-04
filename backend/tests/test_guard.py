import os

import pytest

from hcc import guard, settings

H = str(settings.HOME)

DENIED = {
    "Clients*": [f"{H}/Clients", f"{H}/Clients Archive", f"{H}/Clients/a/b.txt", f"{H}/clients", f"{H}/CLIENTS archive/x",
                 "~/Clients", f"{H}/Projects/../Clients"],
    "Trading/conf": [f"{H}/Trading/conf", f"{H}/Trading/conf/live.yaml", f"{H}/trading/CONF/x", f"{H}/Trading/src/../conf/a"],
    "Vault*": [f"{H}/Vault", f"{H}/Vault.jar", f"{H}/vault/creds"],
    "Side Project/credentials*": [f"{H}/Side Project/credentials", f"{H}/Side Project/credentials.json",
                                  f"{H}/side project/Credentials/a"],
    "dotenv": [f"{H}/Projects/x/.env", f"{H}/Projects/x/.env.local", f"{H}/Projects/x/.ENV", f"{H}/.envrc",
               f"{H}/Projects/x/.env/inner"],
}

ALLOWED = [
    f"{H}/Projects/open-bps", f"{H}/Projects/open-bps/src/app.py", f"{H}/Trading",
    f"{H}/Trading/conformance", f"{H}/Trading/src/conf.py", f"{H}/Side Project/src",
    f"{H}/Work Notes", f"{H}/Projects/clients-notes", f"{H}/Projects/x/env.py",
]


@pytest.mark.parametrize("rule,path", [(r, p) for r, ps in DENIED.items() for p in ps])
def test_denied(rule, path):
    assert guard.denied_rule(path) == rule
    with pytest.raises(guard.PathDenied):
        guard.resolve(path)


@pytest.mark.parametrize("path", ALLOWED)
def test_allowed(path):
    assert guard.denied_rule(path) is None


def test_env_prefix_is_component_prefix():
    # `.env*` matches any component starting with .env, by design.
    assert guard.denied_rule(f"{H}/Projects/x/.environment-not") == "dotenv"


def test_relative_rejected():
    assert guard.denied_rule("Projects/x") == "relative-path"


def test_symlink_into_denied_is_rejected(tmp_path):
    link = tmp_path / "innocent"
    os.symlink(f"{H}/Clients Archive", link)  # target need not exist
    assert guard.denied_rule(link) == "Clients*"
    nested = tmp_path / "proj"
    nested.mkdir()
    os.symlink(f"{H}/Trading/conf", nested / "settings")
    assert guard.denied_rule(nested / "settings" / "live.yaml") == "Trading/conf"


def test_denied_name_behind_allowed_symlink_is_rejected(tmp_path):
    # A path *spelled* with a denied name is rejected even if it resolves somewhere harmless.
    target = tmp_path / "harmless"
    target.mkdir()
    lexical = f"{H}/Clients-shortcut"
    assert guard.denied_rule(lexical) == "Clients*"
    assert guard.denied_rule(target) is None


def test_no_configured_rules_still_blocks_dotenv(monkeypatch):
    monkeypatch.setattr(settings, "DENY_UNDER_HOME", ())
    assert guard.denied_rule(f"{H}/Clients") is None
    assert guard.denied_rule(f"{H}/Projects/x/.env") == "dotenv"


@pytest.mark.parametrize("body", ['deny = "Clients*"', 'deny = ["/etc"]', 'deny = ["~/x"]', 'deny = ["a/../b"]',
                                  'deny = ["*"]', 'extra_projects = [3]'])
def test_bad_local_config_is_refused(tmp_path, body):
    cfg = tmp_path / "hcc.local.toml"
    cfg.write_text(body)
    with pytest.raises(ValueError):
        settings._load_local(cfg)


def test_missing_local_config_means_no_rules(tmp_path):
    assert settings._load_local(tmp_path / "absent.toml") == {}
