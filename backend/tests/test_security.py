import pytest
from fastapi.testclient import TestClient

from hcc import security
from hcc.main import create_app

TOKEN = "t" * 43
GOOD = {"host": "127.0.0.1:49500", "x-hcc-token": TOKEN}


@pytest.fixture
def client():
    # No `with`: the lifespan (which shells out to hermes) does not run.
    return TestClient(security.RequestGate(create_app(TOKEN), TOKEN))


def test_good_request_passes(client):
    r = client.get("/health", headers=GOOD)
    assert r.status_code == 200 and r.json()["ok"] is True


@pytest.mark.parametrize("headers,reason", [
    ({"host": "127.0.0.1:49500"}, "token"),
    ({"host": "127.0.0.1:49500", "x-hcc-token": "wrong"}, "token"),
    ({"host": "localhost:49500", "x-hcc-token": TOKEN}, "host"),
    ({"host": "evil.example:49500", "x-hcc-token": TOKEN}, "host"),
    ({**GOOD, "origin": "http://127.0.0.1:49502"}, "origin"),
    ({**GOOD, "origin": "https://evil.example"}, "origin"),
])
def test_rejections(client, headers, reason):
    r = client.get("/health", headers=headers)
    assert r.status_code == 403
    assert r.json() == {"error": "forbidden", "reason": reason}


def test_no_docs_surface(client):
    for path in ("/docs", "/openapi.json", "/redoc"):
        assert client.get(path, headers=GOOD).status_code == 404


def test_unknown_project_404(client):
    r = client.post("/runs", headers=GOOD, json={"project_id": "nope", "prompt": "hi"})
    assert r.status_code == 404


@pytest.mark.parametrize("model", ["--yolo", "a b", ""])
def test_model_id_validated(client, model):
    r = client.post("/runs", headers=GOOD, json={"project_id": "x", "prompt": "hi", "model": model})
    assert r.status_code == 422


def test_redaction(monkeypatch):
    secret = "s3cr3t-value-123456"
    monkeypatch.setattr(security._secrets, "values", lambda: (secret,))
    assert security.redact(f"a {secret} b") == "a [redacted] b"


def test_redacted_json_response(monkeypatch):
    from hcc.main import RedactedJSON
    secret = "another-secret-987654"
    monkeypatch.setattr(security._secrets, "values", lambda: (secret,))
    assert secret not in RedactedJSON({"x": f"leak {secret}"}).body.decode()


def test_mint_token_file_mode(tmp_path, monkeypatch):
    from hcc import settings
    monkeypatch.setattr(settings, "RUNTIME_DIR", tmp_path / ".hcc")
    monkeypatch.setattr(settings, "BRIDGE_TOKEN_FILE", tmp_path / ".hcc" / "bridge-token")
    tok = security.mint_bridge_token()
    assert len(tok) >= 40
    assert (tmp_path / ".hcc" / "bridge-token").stat().st_mode & 0o777 == 0o600
    assert (tmp_path / ".hcc").stat().st_mode & 0o777 == 0o700
