import copy
import time

import pytest

from app.ai import Insights
from app.errors import AIError
from app.report import _axis, _short, _value, to_pdf
from insightflow_db.language import set_language


class FakeAI:
    enabled = True

    def __init__(self, error=None):
        self.error = error

    def insights(self, context):
        if self.error:
            raise self.error
        return Insights(summary="Καλή χρονιά.", highlights=["Πρώτο", "Δεύτερο"]).model_dump()


def test_report_is_a_snapshot(user, other, demo):
    path = f"/datasets/{demo}"
    body = {"title": " Έκθεση ", "from": "2026-01-01", "to": "2026-06-30",
            "filters": [{"column": "Πόλη", "value": "Αθήνα"}]}
    scope = {"from": body["from"], "to": body["to"], "filter": "Πόλη:Αθήνα"}
    created = user.ok("POST", path + "/reports", 201, json=body)
    content = created["content"]
    assert created["title"] == "Έκθεση" and content["insights"] is None
    assert content["kpis"] == user.ok("GET", path + "/kpis", params=scope)
    assert content["rows"] == user.ok("GET", path + "/rows", params=scope)["total"]
    trend = content["charts"][0]
    assert trend["kind"] == "line" and trend["labels"] == [f"2026-0{m}" for m in range(1, 7)]
    assert all("Πόλη" not in c["title"] for c in content["charts"])  # one city left after the filter
    bars = content["charts"][1]
    assert bars["values"] == sorted(bars["values"], reverse=True)
    assert sum(bars["values"]) == pytest.approx(sum(trend["values"]))

    listed = user.ok("GET", "/reports")
    assert listed == [{k: v for k, v in created.items() if k != "content"}]
    pdf = user("GET", f"/reports/{created['id']}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert pdf.headers["content-type"] == "application/pdf"
    assert "%CE%88" in pdf.headers["content-disposition"]
    assert user.ok("GET", "/overview")["recent_activity"][0]["kind"] == "report"

    assert other.ok("GET", "/reports") == []
    assert other("POST", path + "/reports", json=body).status_code == 404
    for method, end in (("GET", ""), ("GET", "/pdf"), ("DELETE", "")):
        assert other(method, f"/reports/{created['id']}{end}").status_code == 404

    user.ok("DELETE", path, 204)
    assert user.ok("GET", f"/reports/{created['id']}")["content"] == content
    assert user("GET", f"/reports/{created['id']}/pdf").status_code == 200
    user.ok("DELETE", f"/reports/{created['id']}", 204)
    assert user.ok("GET", "/reports") == []


def test_invalid_reports(client, user, demo):
    path = f"/datasets/{demo}/reports"
    for body in ({}, {"title": "  "}, {"title": "x" * 201}, {"title": "x", "from": "1990-01-01", "to": "1990-01-02"},
                 {"title": "x", "filters": [{"column": "nope", "value": "1"}]}):
        assert user("POST", path, json=body).status_code == 422, body
    assert client.get("/api/reports").status_code == 401
    assert user("POST", path, json={"title": "x", "insights": True}).status_code == 503  # no key in tests
    assert user.ok("GET", "/reports") == []


def test_report_with_ai(client, user, demo, monkeypatch):
    path = f"/datasets/{demo}/reports"
    monkeypatch.setitem(client.app.state._state, "ai", FakeAI())
    created = user.ok("POST", path, 201, json={"title": "AI", "insights": True})
    assert created["content"]["insights"]["highlights"] == ["Πρώτο", "Δεύτερο"]
    assert user("GET", f"/reports/{created['id']}/pdf").status_code == 200
    monkeypatch.setitem(client.app.state._state, "ai", FakeAI(AIError(503, "όχι τώρα")))
    assert user("POST", path, json={"title": "χωρίς", "insights": True}).status_code == 503
    assert len(user.ok("GET", "/reports")) == 1


@pytest.mark.parametrize("csv,kinds", [
    ("a\n1\n2\n", []),
    ("Ημ,Ποσό\n2026-01-01,5\n2026-01-04,7\n", ["line"]),
    ("Ημ,Ποσό\n2026-01-01,-5\n", ["line"]),
    ("Πόλη,Ποσό\nΑ,-5\nΒ,3\nΒ,\n", ["bar"]),
    ("Πόλη,Είδος\nΑ,x\nΒ,y\n", ["bar", "bar"]),
])
def test_unusual_datasets(user, csv, kinds):
    dataset = user.upload(csv).json()
    created = user.ok("POST", f"/datasets/{dataset['id']}/reports", 201, json={"title": "Τ"})
    assert [c["kind"] for c in created["content"]["charts"]] == kinds
    assert user("GET", f"/reports/{created['id']}/pdf").status_code == 200
    if csv.startswith("Ημ,Ποσό\n2026-01-01,5"):
        assert created["content"]["charts"][0]["values"] == [5, 0, 0, 7]


def test_pdf_survives_long_and_odd_text():
    long = "πολύ_μεγάλο_όνομα_χωρίς_κενά" * 7
    kpi = {"label": long, "value": 1e15, "format": "currency", "change_pct": -0.5}
    report = {
        "title": long, "dataset_name": long + " 😀 中文 \x01 **x**", "created_at": "2026-01-01T00:00:00+00:00",
        "content": {
            "rows": 1, "period": None, "scope": {"from": "2026-01-01", "to": None,
                                                  "filters": [{"column": long, "value": "<b>"}] * 30},
            "kpis": [kpi, {**kpi, "value": None, "change_pct": None}] * 10,
            "charts": [{"kind": "bar", "title": long, "format": "percent", "labels": [long, ""],
                        "values": [0, 0], "total": 12},
                       {"kind": "line", "title": long, "format": "number", "total": 4,
                        "labels": ["2026-01", "2026-02", "2026-03", "2026-04"], "values": [0, None, 0, 0]}],
            "insights": {"summary": "λέξη " * 2000, "highlights": [long, "σύντομο " * 300]},
        },
    }
    before = copy.deepcopy(report)
    start = time.perf_counter()
    assert to_pdf(report).startswith(b"%PDF") and report == before
    assert time.perf_counter() - start < 10


def test_greek_formats():
    set_language("el")
    assert _axis(0, 439_866) == [0, 200_000, 400_000, 600_000] and _axis(-5, 0) == [-6, -4, -2, 0]
    assert _value(1234567.5, "currency") == "1.234.567,50 €"
    assert (_value(1200, "number"), _value(0.125, "percent"), _value(None, "number")) == ("1.200", "12,5%", "–")
    assert (_short(2_500_000, "number"), _short(45_000, "currency"), _short(100, "number")) == (
        "2,5 εκ.", "45 χιλ.", "100")


def test_english_formats():
    assert (_value(1234567.5, "currency"), _value(-5, "currency")) == ("€1,234,567.50", "-€5.00")
    assert (_value(1234.56, "number"), _value(0.125, "percent"), _value(None, "number")) == ("1,234.56", "12.5%", "–")
    assert (_short(2_500_000, "number"), _short(45_000, "currency"), _short(3e9, "number")) == ("2.5M", "45K", "3B")
