import pytest

from hcc import settings

# Stand-in deny rules, so tests never depend on the developer's own hcc.local.toml.
TEST_DENY = ("Clients*", "Trading/conf", "Vault*", "Side Project/credentials*")


@pytest.fixture(autouse=True)
def _test_deny_rules(monkeypatch):
    monkeypatch.setattr(settings, "DENY_UNDER_HOME", TEST_DENY)
