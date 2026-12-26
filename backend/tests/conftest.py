"""Runs against a temporary PostgreSQL server that is deleted afterwards."""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).parent.parent))
from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402
from insightflow_db.language import set_language  # noqa: E402

BIN = Path(os.environ.get("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin"))


@pytest.fixture(autouse=True)
def english():
    """Tests that call the code directly start with the default language."""
    set_language(None)


@pytest.fixture(scope="session")
def dsn():
    folder = tempfile.mkdtemp(prefix="insightflow_api_test_")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    subprocess.run([BIN / "initdb", "-D", f"{folder}/data", "-U", "postgres", "-A", "trust",
                    "-E", "UTF8", "--locale=C"], check=True, **quiet)
    subprocess.run([BIN / "pg_ctl", "-D", f"{folder}/data", "-l", f"{folder}/log", "-w",
                    "-o", f"-p {port} -c listen_addresses=127.0.0.1", "start"], check=True, **quiet)
    yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    subprocess.run([BIN / "pg_ctl", "-D", f"{folder}/data", "-m", "fast", "-w", "stop"], **quiet)
    shutil.rmtree(folder, ignore_errors=True)


@pytest.fixture(scope="session")
def client(dsn, tmp_path_factory):
    site = tmp_path_factory.mktemp("site")
    (site / "index.html").write_text("<title>InsightFlow</title>", encoding="utf-8")
    app = create_app(Settings(dsn=dsn, jwt_secret="t" * 40, frontend_dir=str(site)))
    with TestClient(app) as test_client:
        yield test_client


class Account:
    count = 0

    def __init__(self, client):
        Account.count += 1
        self.client, self.email = client, f"user{Account.count}@example.com"
        reply = client.post("/api/auth/register",
                            json={"name": "Δοκιμή", "email": self.email, "password": "test-pass-1"})
        assert reply.status_code == 201, reply.text
        self.id = reply.json()["user"]["id"]
        self.headers = {"Authorization": f"Bearer {reply.json()['access_token']}"}

    def __call__(self, method, path, **kwargs):
        return self.client.request(method, "/api" + path, headers=self.headers, **kwargs)

    def ok(self, method, path, status=200, **kwargs):
        reply = self(method, path, **kwargs)
        assert reply.status_code == status, reply.text
        return reply.json() if reply.content else None

    def upload(self, content, name="δοκιμή.csv"):
        content = content.encode() if isinstance(content, str) else content
        return self("POST", "/datasets", files={"file": (name, content)})


@pytest.fixture
def user(client):
    return Account(client)


@pytest.fixture
def other(client):
    return Account(client)


@pytest.fixture
def demo(client, user):
    """The Greek demo data, so that most tests also cover Greek column names."""
    from insightflow_db import demo as data
    set_language("el")
    try:
        return data.seed(client.app.state.db, user.id)["id"]
    finally:
        set_language(None)
