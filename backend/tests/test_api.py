from datetime import timedelta
from types import SimpleNamespace

import pytest

from app import security
from app.ai import Answer, Assistant, Insights

CSV = ("Ημ,Πόλη,Ποσό,Κόστος\n2026-01-01,Αθήνα,10,1\n2026-01-01,Αθήνα,10,1\n"
       "2026-01-02,Πάτρα,,2\n2026-02-01,,40,4\n")


def test_account(client, user):
    assert user.ok("GET", "/auth/me")["email"] == user.email
    assert user.ok("PATCH", "/auth/me", json={"name": " Νέο "})["name"] == "Νέο"
    assert client.post("/api/auth/register", json={
        "name": "Χ", "email": user.email.upper(), "password": "test-pass-1"}).status_code == 409
    wrong = {"current_password": "nope", "new_password": "test-pass-2"}
    assert user("POST", "/auth/password", json=wrong).status_code == 422
    user.ok("POST", "/auth/password", 204, json={**wrong, "current_password": "test-pass-1"})
    for password, status in (("test-pass-1", 401), ("test-pass-2", 200)):
        assert client.post("/api/auth/login",
                           json={"email": user.email, "password": password}).status_code == status
    assert client.post("/api/auth/login", json={"email": "none@example.com", "password": "x"}).status_code == 401


def test_session_ends_after_30_minutes(client, user, monkeypatch):
    def session():
        reply = client.post("/api/auth/login", json={"email": user.email, "password": "test-pass-1"}).json()
        return reply["expires_in"], {"Authorization": f"Bearer {reply['access_token']}"}

    seconds, headers = session()
    assert seconds == 30 * 60 and client.get("/api/auth/me", headers=headers).status_code == 200
    claims = security.jwt.decode(headers["Authorization"][7:], options={"verify_signature": False})
    assert abs(claims["exp"] - security.datetime.now().timestamp() - 30 * 60) < 60
    monkeypatch.setattr(security, "TOKEN_LIFETIME", timedelta(seconds=-1))
    assert client.get("/api/auth/me", headers=session()[1]).status_code == 401


def test_errors_are_text(client, user):
    for reply, status in (
        (client.get("/api/auth/me"), 401),
        (client.get("/api/auth/me", headers={"Authorization": "Bearer x.y.z"}), 401),
        (client.post("/api/auth/register", json={"name": "a", "email": "bad", "password": "short"}), 422),
        (client.post("/api/auth/register", content="{"), 422),
        (user("GET", "/datasets/abc"), 422),
        (user("GET", "/datasets/99999999999999999999999"), 404),
        (user("GET", "/nothing"), 404),
        (user.upload("a,b\n1,2", "a.txt"), 415),
        (user.upload(b"a" * (20 * 1024 * 1024 + 1)), 413),
        (user.upload(""), 422),
    ):
        assert reply.status_code == status, reply.text
        assert isinstance(reply.json()["detail"], str)


def test_frontend_is_served(client):
    for path in ("/", "/datasets/5"):
        assert "InsightFlow" in client.get(path).text
    assert client.get("/missing.js").status_code == 404


def test_upload_and_explore(user):
    reply = user.upload(CSV)
    assert reply.status_code == 201, reply.text
    dataset = reply.json()
    path = f"/datasets/{dataset['id']}"
    assert (dataset["name"], dataset["rows"], dataset["file_type"]) == ("δοκιμή", 4, "csv")
    assert dataset["config"]["date_column"] == "Ημ"
    assert user.ok("GET", path) == user.ok("GET", "/datasets")[0] == dataset

    summary = user.ok("GET", path + "/summary")
    assert (summary["missing_total"], summary["duplicate_rows"]) == (2, 1)
    amount = summary["column_stats"][2]
    assert (amount["mean"], amount["median"], amount["max"], amount["unique"]) == (20, 10, 40, 2)
    assert summary["column_stats"][0]["max"] == "2026-02-01"
    assert user.ok("GET", path + "/correlations")["columns"] == ["Ποσό", "Κόστος"]

    page = user.ok("GET", path + "/rows", params={"filter": "Πόλη:Αθήνα", "page_size": 1})
    assert page["total"] == 2 and page["items"][0]["Ποσό"] == 10
    assert user.ok("GET", path + "/columns/Πόλη/values") == {"values": ["Αθήνα", "Πάτρα"]}
    january = {"from": "2026-01-01", "to": "2026-01-31"}
    assert user.ok("GET", path + "/kpis", params=january)[0]["value"] == 3
    chart = user.ok("GET", path + "/chart", params={"x": "Ημ", "y": "Ποσό", "interval": "month"})
    assert chart["labels"] == ["2026-01", "2026-02"] and chart["series"][0]["values"] == [20, 40]
    assert user.ok("GET", path + "/scatter", params={"x": "Ποσό", "y": "Κόστος", "limit": 2})["total"] == 3
    bins = user.ok("GET", path + "/histogram", params={"column": "Ποσό", "bins": 3})["bins"]
    assert [b["count"] for b in bins] == [2, 0, 1]
    for bad in ("/rows?filter=X:1", "/rows?from=χθες", "/scatter?x=Πόλη&y=Ποσό", "/chart?x=X"):
        assert user("GET", path + bad).status_code == 422, bad

    for fmt in ("csv", "xlsx"):
        file = user("GET", path + "/export", params={"format": fmt, **january})
        assert file.status_code == 200 and "%CE%B4" in file.headers["content-disposition"]
        assert user.upload(file.content, f"b.{fmt}").json()["rows"] == 3

    renamed = user.ok("PATCH", path, json={"name": "Άλλο"})
    assert renamed["name"] == "Άλλο" and renamed["config"] == dataset["config"]
    bad_kpi = {"config": {"kpis": [{"column": "Πόλη", "agg": "sum"}]}}
    assert user("PATCH", path, json=bad_kpi).status_code == 422

    user.ok("GET", path + "/summary")
    user.ok("DELETE", path, 204)
    overview = user.ok("GET", "/overview")
    assert (overview["total_datasets"], overview["total_analyses"]) == (2, 1)
    assert overview["recent_activity"][0]["kind"] == "delete"
    assert overview["recent_activity"][0]["dataset_name"] == "Άλλο"


def test_cleaning(user):
    dataset = user.upload(CSV).json()
    path = f"/datasets/{dataset['id']}"
    steps = [
        {"op": "drop_duplicates"},
        {"op": "fill_missing", "column": "Ποσό", "method": "mean"},
        {"op": "rename_column", "column": "Ποσό", "new_name": "Έσοδα"},
        {"op": "drop_column", "column": "Κόστος"},
        {"op": "drop_missing", "columns": ["Πόλη"]},
        {"op": "filter_rows", "column": "Ημ", "operator": "gte", "value": "2026-01-02"},
    ]
    result = user.ok("POST", path + "/clean", 201, json={"steps": steps})
    assert result["before"] == {"rows": 4, "columns": 4, "missing": 2, "duplicates": 1}
    assert result["after"] == {"rows": 1, "columns": 3, "missing": 0, "duplicates": 0}
    cleaned = result["dataset"]
    assert cleaned["parent_id"] == dataset["id"]
    assert [k["column"] for k in cleaned["config"]["kpis"]] == [None, "Έσοδα"]
    assert user.ok("GET", f"/datasets/{cleaned['id']}/rows")["items"] == [
        {"Ημ": "2026-01-02", "Πόλη": "Πάτρα", "Έσοδα": 25}]
    assert user.ok("GET", path)["rows"] == 4
    history = user.ok("GET", path + "/cleaning-history")
    assert history[0]["dataset_id"] == cleaned["id"] and history[0]["steps"] == steps


@pytest.mark.parametrize("step", [
    {"op": "unknown"},
    {"op": "drop_column", "column": "X"},
    {"op": "fill_missing", "column": "Πόλη", "method": "mean"},
    {"op": "rename_column", "column": "Πόλη", "new_name": "Ποσό"},
    {"op": "filter_rows", "column": "Ποσό", "operator": "gt", "value": "abc"},
    {"op": "filter_rows", "column": "Ποσό", "operator": "gt", "value": 1000},
])
def test_bad_cleaning_creates_nothing(user, step):
    dataset = user.upload(CSV).json()
    assert user("POST", f"/datasets/{dataset['id']}/clean", json={"steps": [step]}).status_code == 422
    assert len(user.ok("GET", "/datasets")) == 1


def test_change_type(user):
    dataset = user.upload("a,n\nx1,5\n12,6\n").json()
    steps = [{"op": "change_type", "column": "a", "type": "number"},
             {"op": "change_type", "column": "n", "type": "category"},
             {"op": "filter_rows", "column": "n", "operator": "contains", "value": "5"}]
    new = user.ok("POST", f"/datasets/{dataset['id']}/clean", 201, json={"steps": steps})["dataset"]
    assert user.ok("GET", f"/datasets/{new['id']}/rows")["items"] == [{"a": None, "n": "5"}]


def test_machine_learning(user, demo):
    path = f"/datasets/{demo}/ml"
    forecast = user.ok("GET", path + "/forecast", params={"y": "Έσοδα", "periods": 3})
    assert forecast["labels"][-3:] == ["2026-12", "2027-01", "2027-02"]
    assert all(v > 0 for v in forecast["predicted"][-3:])
    user.ok("GET", path + "/forecast", params={"agg": "count", "interval": "day"})
    found = user.ok("GET", path + "/anomalies", params={"column": "Ποσότητα", "limit": 5})
    assert found["total"] > 0 and found["items"][0]["row"]["Ποσότητα"] > 30
    groups = user.ok("GET", path + "/segments", params={"columns": ["Έσοδα", "Ποσότητα"], "k": 3})
    assert sum(s["size"] for s in groups["segments"]) == 2920
    assert user("GET", path + "/anomalies?column=Πόλη").status_code == 422


def test_ai(client, user, demo):
    assert user.ok("GET", "/ai/status") == {"enabled": False}
    assert user("POST", f"/datasets/{demo}/ai/insights", json={}).status_code == 503

    def parse(output_format, **kwargs):
        reply = Answer(answer="Αθήνα") if output_format is Answer else Insights(summary="s", highlights=["h"])
        return SimpleNamespace(stop_reason="end_turn", parsed_output=reply)

    original = client.app.state.ai
    client.app.state.ai = Assistant(None, "m", SimpleNamespace(
        beta=SimpleNamespace(messages=SimpleNamespace(parse=parse))))
    try:
        body = {"from": "2026-01-01", "to": "2026-06-30", "filters": [{"column": "Πόλη", "value": "Αθήνα"}]}
        assert user.ok("POST", f"/datasets/{demo}/ai/insights", json=body) == {"summary": "s", "highlights": ["h"]}
        assert user.ok("POST", f"/datasets/{demo}/ai/ask", json={**body, "question": "Πού;"}) == {"answer": "Αθήνα"}
        empty = {"filters": [{"column": "Πόλη", "value": "Βόλος"}]}
        assert user("POST", f"/datasets/{demo}/ai/insights", json=empty).status_code == 422
    finally:
        client.app.state.ai = original


def test_other_users_get_404(client, user, other):
    dataset = user.upload(CSV).json()
    bodies = {"clean": {"steps": [{"op": "drop_duplicates"}]}, "ask": {"question": "?"}}
    query = {"x": "Ποσό", "y": "Ποσό", "column": "Ποσό", "columns": "Ποσό"}
    checked = 0
    for path, methods in client.app.openapi()["paths"].items():
        if "{dataset_id}" not in path:
            continue
        for method in methods:
            url = path.removeprefix("/api").format(dataset_id=dataset["id"], name="Πόλη")
            json = bodies.get(path.rsplit("/", 1)[-1], {}) if method in ("post", "patch") else None
            assert other(method.upper(), url, params=query, json=json).status_code == 404, (method, path)
            assert client.request(method, "/api" + url, params=query, json=json).status_code == 401, (method, path)
            checked += 1
    assert checked >= 18
    assert user.ok("GET", "/datasets") == [dataset]


def test_totals(user, other):
    path = f"/datasets/{user.upload('Κατ:ηγορία,Net: total' + chr(10) + 'α,10' + chr(10) + 'β,30').json()['id']}/totals"

    def ask(*measures, status=200, who=user, **more):
        return who.ok("GET", path, status, params={"measure": list(measures), **more})
    # Column names may contain ':'.
    assert ask("sum:Net: total", "avg:Net: total", "count:", "count") == {"values": [40, 20, 2, 2]}
    assert ask("sum:Net: total", filter="Κατ:ηγορία:α") == {"values": [10]}
    ask(status=422)
    ask(*["count:"] * 41, status=422)
    ask("sum:", status=422)
    ask("drop:Net: total", status=422)
    ask("count:", status=404, who=other)


def test_totals_edge_cases(user):
    text = "a,a:b,Ημ\n1,10,2026-01-01\n2,,2026-02-01\n,,2026-02-02\n"
    path = f"/datasets/{user.upload(text).json()['id']}/totals"

    def ask(*measures, status=200, **more):
        return user.ok("GET", path, status, params={"measure": list(measures), **more})
    assert ask("sum:a", "sum:a:b", "count:a", "count:a:b", "count:") == {"values": [3, 10, 2, 1, 3]}
    assert ask("sum:a", "sum:a") == {"values": [3, 3]}  # one value per measure, also when repeated
    # Nothing to add up is null and not 0: first an empty period, then rows without a value.
    assert ask("sum:a", "avg:a", "count:a", "count:", **{"from": "2020-01-01", "to": "2020-01-31"}) == {
        "values": [None, None, 0, 0]}
    assert ask("sum:a:b", "count:", **{"from": "2026-02-01"}) == {"values": [None, 2]}
    assert ask("count:", filter=["a:1", "a:2"]) == {"values": [2]}
    for bad in ("", ":a", "SUM:a", "max:a", "sum:Ημ", "sum:missing", "sum: a", "count:a;b"):
        ask("count:", bad, status=422)
    ask("count:", status=422, filter="missing:1")
    ask("count:", status=422, **{"from": "2026-02-01", "to": "2026-01-01"})
    assert ask(*["count:"] * 40) == {"values": [3] * 40}


def test_compare_two_datasets(user):
    """What the Compare page does: the same figures from two files with different names and periods."""
    english = ("Date,City,Revenue\n2025-01-10,Athens,100\n2025-01-20,Patras,50.5\n"
               "2025-02-05,Athens,200\n2025-03-01,Patras,999\n")
    greek = ("Ημερομηνία,Πόλη,Έσοδα\n2026-01-15,Αθήνα,300\n2026-02-01,Πάτρα,20\n"
             "2026-02-28,Αθήνα,80\n2026-02-28,Αθήνα,\n")
    cases = [  # totals: sum, average of the filled values, filled values, rows
        (english, "Revenue", "Date", "City:Athens", {"from": "2025-01-01", "to": "2025-02-28"},
         [350.5, 350.5 / 3, 3, 3], ["2025-01", "2025-02"], [150.5, 200], [300, 150, 2, 2]),
        (greek, "Έσοδα", "Ημερομηνία", "Πόλη:Αθήνα", {"from": "2026-01-01", "to": "2026-02-28"},
         [400, 400 / 3, 3, 4], ["2026-01", "2026-02"], [300, 100], [380, 190, 2, 3]),
    ]
    paths = [f"/datasets/{user.upload(case[0]).json()['id']}" for case in cases]
    for path, (_, y, date, city, period, expected, months, by_month, filtered) in zip(paths, cases):
        measures = {"measure": [f"sum:{y}", f"avg:{y}", f"count:{y}", "count:"], **period}
        assert user.ok("GET", path + "/totals", params=measures)["values"] == pytest.approx(expected)
        assert user.ok("GET", path + "/totals", params={**measures, "filter": city})["values"] == filtered
        chart = user.ok("GET", path + "/chart", params={"x": date, "y": y, "interval": "month", **period})
        assert (chart["labels"], chart["series"][0]["values"]) == (months, by_month)
        assert sum(by_month) == expected[0]
    # The column of one file does not exist in the other.
    user.ok("GET", paths[0] + "/totals", 422, params={"measure": "sum:Έσοδα"})
    user.ok("GET", paths[1] + "/totals", 422, params={"measure": "sum:Revenue"})


def test_demo_dataset(client, user, other):
    assert client.post("/api/datasets/demo").status_code == 401
    dataset = user.ok("POST", "/datasets/demo", 201)
    assert dataset["rows"] == 2920 and dataset["config"]["date_column"] == "Date"
    assert user.ok("GET", "/overview")["recent_activity"][0]["kind"] == "upload"
    assert other.ok("GET", "/datasets") == []
    assert other("GET", f"/datasets/{dataset['id']}").status_code == 404
