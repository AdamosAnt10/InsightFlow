import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import limits as module
from app.config import Settings
from app.limits import Limits
from app.main import create_app

from conftest import Account


@pytest.fixture(scope="module")
def demo_client(dsn):
    app = create_app(Settings(dsn=dsn, jwt_secret="t" * 40, public_demo=True, max_upload_mb=1))
    with TestClient(app) as client:
        yield client


@pytest.fixture(autouse=True)
def fresh(demo_client):
    demo_client.app.state.limits._hits.clear()


def test_window():
    now = [0]
    limits = Limits(True, clock=lambda: now[0])
    rule = ("x", "a", 2, 60)
    limits.hit(rule), limits.hit(rule)
    for _ in range(3):
        with pytest.raises(HTTPException) as error:
            limits.hit(rule, ("x", "all", 9, 60))
        assert error.value.status_code == 429 and error.value.headers["Retry-After"] == "60"
    limits.hit(("x", "b", 2, 60))
    now[0] = 60
    limits.hit(rule)
    off = Limits(False)
    for _ in range(5):
        off.hit(rule)


def test_config(client, demo_client):
    assert client.get("/api/config").json() == {"demo": False, "max_upload_mb": 20}
    assert demo_client.get("/api/config").json() == {"demo": True, "max_upload_mb": 1}


def test_login_and_register_limits(demo_client):
    def login(ip, email):
        # A forged X-Forwarded-For must not help.
        return demo_client.post("/api/auth/login", json={"email": email, "password": "x"},
                                headers={"CF-Connecting-IP": ip, "X-Forwarded-For": str(time.time())}).status_code
    account = Account(demo_client)
    assert [login("1.1.1.1", account.email) for _ in range(21)] == [401] * 20 + [429]
    assert login("1.1.1.1", "else@example.com") == 401
    assert login("2.2.2.2", account.email.upper()) == 429
    demo_client.app.state.limits._hits.clear()

    def register(ip, n):
        return demo_client.post("/api/auth/register", headers={"CF-Connecting-IP": ip}, json={
            "name": "x", "email": f"limit{n}@example.com", "password": "test-pass-1"})
    assert [register("2001:db8::1", n).status_code for n in range(5)] == [201] * 5
    refused = register("2001:db8::2", 6)  # same /64
    assert refused.status_code == 429 and refused.json()["detail"] == "Too many attempts. Try again in 60 minutes"
    assert register("2001:db8:1::1", 6).status_code == 201


def test_storage_limits(demo_client, monkeypatch):
    user = Account(demo_client)
    assert user.upload(b"a" * (1024 * 1024 + 1)).status_code == 413
    assert user.upload(b"a" * (3 * 1024 * 1024)).status_code == 413
    monkeypatch.setattr(module, "MAX_DATASETS", 2)
    monkeypatch.setattr(module, "MAX_REPORTS", 1)
    dataset = user.upload("a,b\n1,2\n1,2\n").json()
    path = f"/datasets/{dataset['id']}"
    clean = {"json": {"steps": [{"op": "drop_duplicates"}]}}
    user.ok("POST", path + "/clean", 201, **clean)
    assert user("POST", path + "/clean", **clean).status_code == 409
    assert user.upload("a,b\n1,2\n").status_code == 409
    assert user("POST", "/datasets/demo").status_code == 409
    user.ok("POST", path + "/reports", 201, json={"title": "x"})
    assert user("POST", path + "/reports", json={"title": "x"}).status_code == 409
    monkeypatch.setattr(module, "MAX_DATASETS", 9)
    monkeypatch.setattr(module, "MAX_DATABASE", 1)
    assert user.upload("a,b\n1,2\n").status_code == 507


def test_heavy_work_runs_one_at_a_time(demo_client, monkeypatch):
    from app import main
    user = Account(demo_client)
    dataset = user.upload("a,b\n1,2\n3,4\n").json()
    path = f"/datasets/{dataset['id']}/summary"
    running, most, real = [], [], main.stats.summary

    def slow(*args):
        running.append(1)
        most.append(len(running))
        time.sleep(0.1)
        running.pop()
        return real(*args)
    monkeypatch.setattr(main.stats, "summary", slow)
    replies = []
    threads = [threading.Thread(target=lambda: replies.append(user("GET", path).status_code)) for _ in range(5)]
    [t.start() for t in threads], [t.join() for t in threads]
    assert replies == [200] * 5 and most == [1] * 5
    monkeypatch.setattr(module, "SLOT_WAIT", 0.01)
    threads = [threading.Thread(target=lambda: replies.append(user("GET", path).status_code)) for _ in range(3)]
    [t.start() for t in threads], [t.join() for t in threads]
    assert 503 in replies
    assert user("GET", path).status_code == 200  # a refused request does not keep the slot


def test_compare_page_fits_in_the_limits(demo_client):
    """Two datasets, ten requests at once, opened many times in a row."""
    user = Account(demo_client)
    urls = []
    for _ in range(2):
        path = f"/datasets/{user.upload('d,c,n' + chr(10) + '2026-01-01,x,1' + chr(10) + '2026-02-01,y,2').json()['id']}"
        urls += [path, path + "/summary", path + "/totals?measure=sum:n&measure=count:",
                 path + "/chart?x=d&y=n&interval=month", path + "/chart?x=c&y=n"]
    with ThreadPoolExecutor(10) as pool:
        for _ in range(10):
            assert list(pool.map(lambda url: user("GET", url).status_code, urls)) == [200] * 10


def test_dropped_connections_are_replaced(demo_client):
    import psycopg
    user = Account(demo_client)
    barrier = threading.Barrier(10)

    def use(_):
        with demo_client.app.state.db._connection():
            barrier.wait(30)
    with ThreadPoolExecutor(10) as pool:  # opens every connection the app may have
        list(pool.map(use, range(10)))
    with psycopg.connect(demo_client.app.state.settings.dsn, autocommit=True) as conn:
        conn.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                     "WHERE pid <> pg_backend_pid() AND datname = current_database() AND backend_type = 'client backend'")
    start = time.monotonic()
    for _ in range(4):
        assert user.ok("GET", "/datasets") == []
    assert time.monotonic() - start < 10
