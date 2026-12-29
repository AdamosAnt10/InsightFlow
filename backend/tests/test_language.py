import io
import re
from concurrent.futures import ThreadPoolExecutor

import openpyxl
import pytest

from app import report
from app.ai import Answer, Assistant
from insightflow_db.language import language, set_language

from test_ai import FakeClient, candidate, gemini

EL = {"Accept-Language": "el"}
GREEK = re.compile("[\u0370-\u03ff\u1f00-\u1fff]")


def greek(user, method, path, status=200, **kwargs):
    reply = user.client.request(method, "/api" + path, headers={**user.headers, **EL}, **kwargs)
    assert reply.status_code == status, reply.text
    return reply.json()


@pytest.mark.parametrize("header,expected", [
    (None, "en"), ("", "en"), ("en", "en"), ("el", "el"), ("EL-gr,el;q=0.9,en;q=0.8", "el"), ("fr", "en"), (";,", "en")])
def test_header(header, expected):
    set_language(header)
    assert language() == expected


def test_errors_in_both_languages(client, user):
    big = {"content-length": str(30 * 1024 * 1024)}
    cases = [  # raised in a dependency, an endpoint, the database, a validator, the body middleware, the last route
        (("GET", "/auth/me"), {}, "You need to sign in", "Χρειάζεται σύνδεση"),
        (("POST", "/auth/login"), {"json": {"email": "none@example.com", "password": "x"}},
         "Wrong email or password", "Λάθος email ή κωδικός"),
        (("POST", "/auth/register"), {"json": {"name": "a", "email": user.email, "password": "test-pass-1"}},
         "An account with this email already exists", "Υπάρχει ήδη λογαριασμός με αυτό το email"),
        (("POST", "/auth/register"), {"json": {"name": "a", "email": "a@example.com", "password": "short"}},
         "Invalid request: password needs at least 8 characters",
         "Μη έγκυρο αίτημα: password χρειάζεται τουλάχιστον 8 χαρακτήρες"),
        (("POST", "/auth/register"), {"json": {"email": "a@example.com", "password": "test-pass-1"}},
         "Invalid request: name is missing", "Μη έγκυρο αίτημα: name λείπει"),
        (("POST", "/auth/register"), {"json": {"name": " ", "email": "a@example.com", "password": "test-pass-1"}},
         "Invalid request: name does not have a valid value", "Μη έγκυρο αίτημα: name δεν έχει έγκυρη τιμή"),
        (("POST", "/datasets"), {"headers": big}, "The file is larger than 20 MB", "Το αρχείο ξεπερνά τα 20 MB"),
        (("GET", "/nothing"), {}, "There is no such endpoint", "Δεν υπάρχει αυτό το endpoint"),
    ]
    for (method, path), options, en, el in cases:
        headers = options.pop("headers", {})
        # Greek first, then no header: a language must not stay behind for the next request.
        for extra, expected in ((EL, el), ({}, en), ({"Accept-Language": "el-GR"}, el), ({"Accept-Language": "de"}, en)):
            reply = client.request(method, "/api" + path, headers={**headers, **extra}, **options)
            assert reply.json() == {"detail": expected}, path


def test_dataset_errors(user):
    path = f"/datasets/{user.upload('a,b' + chr(10) + '1,x').json()['id']}"
    for end, en, el in (("/histogram?column=b", "Column “b” does not have a suitable type", "Η στήλη «b» δεν έχει κατάλληλο τύπο"),
                        ("/chart?x=c", "Unknown column: c", "Άγνωστη στήλη: c"),
                        ("/rows?filter=c:1", "Invalid filter: c:1", "Μη έγκυρο φίλτρο: c:1")):
        assert user.ok("GET", path + end, 422)["detail"] == en
        assert greek(user, "GET", path + end, 422)["detail"] == el
    step = {"steps": [{"op": "drop_column", "column": "c"}]}
    assert user.ok("POST", path + "/clean", 422, json=step)["detail"] == "Step 1: Unknown column: c"
    assert greek(user, "POST", path + "/clean", 422, json=step)["detail"] == "Βήμα 1: Άγνωστη στήλη: c"


def test_totals_errors(user, other):
    path = f"/datasets/{user.upload('a,b' + chr(10) + '1,x').json()['id']}/totals"
    for query, en, el in (
            ("", "Invalid request: measure is missing", "Μη έγκυρο αίτημα: measure λείπει"),
            ("?" + "&".join(["measure=count:"] * 41), "Invalid request: measure does not have a valid value",
             "Μη έγκυρο αίτημα: measure δεν έχει έγκυρη τιμή"),
            ("?measure=max:a", "Unknown calculation: max", "Άγνωστος υπολογισμός: max"),
            ("?measure=sum:", "A sum or average needs a column", "Χρειάζεται στήλη για άθροισμα ή μέσο όρο"),
            ("?measure=sum:c", "Unknown column: c", "Άγνωστη στήλη: c"),
            ("?measure=sum:b", "Column “b” does not have a suitable type", "Η στήλη «b» δεν έχει κατάλληλο τύπο"),
            ("?measure=count:&filter=c:1", "Invalid filter: c:1", "Μη έγκυρο φίλτρο: c:1")):
        assert greek(user, "GET", path + query, 422)["detail"] == el
        assert user.ok("GET", path + query, 422)["detail"] == en
    assert greek(other, "GET", path + "?measure=count:", 404)["detail"] == "Το dataset δεν βρέθηκε"
    assert other.ok("GET", path + "?measure=count:", 404)["detail"] == "Dataset not found"


def test_requests_at_the_same_time(client):
    def ask(i):
        return client.get("/api/auth/me", headers=EL if i % 2 else {}).json()["detail"]
    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(ask, range(80)))
    assert answers == ["You need to sign in", "Χρειάζεται σύνδεση"] * 40


def test_kpi_labels_follow_the_request(user):
    text = "Discount,Τζίρος\n5%,10\n10%,20\n20%,40\n"
    english = user.upload(text).json()
    made_in_greek = greek(user, "POST", "/datasets", 201, files={"file": ("x.csv", text.encode())})
    en, el = (["Row count", "Total: Τζίρος", "Average: Discount"],
              ["Πλήθος γραμμών", "Σύνολο: Τζίρος", "Μέσος όρος: Discount"])

    def labels(kpis):
        return [k["label"] for k in kpis]
    assert labels(english["config"]["kpis"]) == en and labels(made_in_greek["config"]["kpis"]) == el
    for path in (f"/datasets/{english['id']}", f"/datasets/{made_in_greek['id']}"):
        assert labels(user.ok("GET", path)["config"]["kpis"]) == en
        assert labels(greek(user, "GET", path)["config"]["kpis"]) == el
        assert labels(user.ok("GET", path + "/kpis")) == en and labels(greek(user, "GET", path + "/kpis")) == el
    assert all(labels(d["config"]["kpis"]) == el for d in greek(user, "GET", "/datasets"))

    own = [{"column": "Τζίρος", "agg": "sum", "label": "Τα έσοδά μου"},  # written by the user
           {"column": "Τζίρος", "agg": "avg", "label": "Σύνολο: Τζίρος"},  # automatic, but for another calculation
           {"column": "Τζίρος", "agg": "sum", "label": "Σύνολο: Discount"},  # ... or another column
           {"column": "Τζίρος", "agg": "sum", "label": "Σύνολο: Τζίρος"},
           {"column": "Τζίρος", "agg": "count", "label": ""}, {"column": None, "agg": "count", "label": ""}]
    saved = user.ok("PATCH", f"/datasets/{english['id']}", json={"config": {"kpis": own}})
    assert labels(saved["config"]["kpis"]) == ["Τα έσοδά μου", "Σύνολο: Τζίρος", "Σύνολο: Discount", "Total: Τζίρος",
                                               "Τζίρος", "Row count"]


def test_names_the_app_makes_up(user):
    text = "City,\nAthens,1\n,2\n"
    dataset = user.upload(text, ".csv").json()
    other = greek(user, "POST", "/datasets", 201, files={"file": (".csv", text.encode())})
    assert (dataset["name"], dataset["columns"][1]["name"]) == ("Untitled", "Column 2")
    assert (other["name"], other["columns"][1]["name"]) == ("Χωρίς όνομα", "Στήλη 2")
    path = f"/datasets/{dataset['id']}"
    chart = {"params": {"x": "City", "agg": "count"}}
    en, el = user.ok("GET", path + "/chart", **chart), greek(user, "GET", path + "/chart", **chart)
    assert sorted(en["labels"]) == ["(empty)", "Athens"] and en["series"][0]["name"] == "Count"
    assert "(κενό)" in el["labels"] and el["series"][0]["name"] == "Πλήθος"
    steps = {"json": {"steps": [{"op": "drop_duplicates"}]}}
    assert user.ok("POST", path + "/clean", 201, **steps)["dataset"]["name"] == "Untitled (cleaned)"
    assert greek(user, "POST", path + "/clean", 201, **steps)["dataset"]["name"] == "Untitled (καθαρισμένο)"


def test_demo_in_both_languages(user):
    en, el = user.ok("POST", "/datasets/demo", 201), greek(user, "POST", "/datasets/demo", 201)
    assert en["name"] == "Demo sales" and el["name"] == "Demo πωλήσεις"
    assert [c["name"] for c in en["columns"]] == ["Date", "City", "Product", "Quantity", "Revenue", "Cost"]
    assert [k["label"] for k in en["config"]["kpis"]] == ["Orders", "Total revenue", "Total cost", "Average order"]
    assert [k["label"] for k in el["config"]["kpis"]] == ["Παραγγελίες", "Σύνολο εσόδων", "Σύνολο κόστους", "Μέση παραγγελία"]
    path = f"/datasets/{en['id']}"
    assert user.ok("GET", path + "/columns/City/values")["values"] == ["Athens", "Heraklion", "Patras", "Thessaloniki"]
    assert user.ok("GET", path + "/columns/Product/values")["values"] == ["Headphones", "Keyboard", "Laptop", "Monitor"]
    assert not GREEK.search(user("GET", path + "/export").text)

    def numbers(dataset):
        return [k["value"] for k in user.ok("GET", f"/datasets/{dataset['id']}/kpis")]
    assert numbers(en) == numbers(el)


@pytest.mark.parametrize("kind, rows, dated", [("staff", 84 * 18, True), ("stock", 312, False)])
def test_other_demo_data(user, kind, rows, dated):
    def load(ask):
        dataset = ask("POST", f"/datasets/demo?kind={kind}", 201)
        assert dataset["rows"] == rows and bool(dataset["config"]["date_column"]) == dated
        kpis = user.ok("GET", f"/datasets/{dataset['id']}/kpis")
        assert len(kpis) == 4 and all(k["value"] > 0 for k in kpis)
        return dataset, [k["value"] for k in kpis]
    en, numbers = load(user.ok)
    el, same = load(lambda *args: greek(user, *args))
    assert numbers == same
    assert not GREEK.search(user("GET", f"/datasets/{en['id']}/export").text)
    assert GREEK.search(el["name"]) and all(GREEK.search(k["label"]) for k in el["config"]["kpis"])
    assert user("POST", "/datasets/demo?kind=other").status_code == 422


def test_forecast_of_monthly_figures_keeps_every_month(user):
    dataset = user.ok("POST", "/datasets/demo?kind=staff", 201)
    result = user.ok("GET", f"/datasets/{dataset['id']}/ml/forecast", params={"y": "Hours", "periods": 3})
    assert len(result["labels"]) == 21 and result["predicted"][17] is None and result["actual"][17] > 0


@pytest.fixture
def printed(monkeypatch):
    """Every text that is drawn on a PDF."""
    texts = []
    for name, position in (("text", 2), ("cell", 2), ("multi_cell", 2)):
        original = getattr(report.FPDF, name)

        def spy(self, *args, _original=original, _position=position, **kwargs):
            texts.append(str(args[_position]) if len(args) > _position else str(kwargs.get("text", "")))
            return _original(self, *args, **kwargs)
        monkeypatch.setattr(report.FPDF, name, spy)
    return texts


def test_pdf_keeps_the_language_of_the_snapshot(user, printed):
    dataset = user.ok("POST", "/datasets/demo", 201)
    path, body = f"/datasets/{dataset['id']}/reports", {"title": "Sales", "from": "2026-01-01", "to": "2026-06-30"}
    en, el = user.ok("POST", path, 201, json=body), greek(user, "POST", path, 201, json=body)
    assert (en["content"]["language"], el["content"]["language"]) == ("en", "el")
    assert [c["title"] for c in en["content"]["charts"]][:2] == ["Sum: Revenue by month", "Sum: Revenue by City"]
    assert [c["title"] for c in el["content"]["charts"]][:2] == ["Άθροισμα: Revenue ανά μήνα", "Άθροισμα: Revenue ανά City"]
    revenue = en["content"]["kpis"][1]["value"]
    english_money = f"€{revenue:,.2f}"
    greek_money = f"{revenue:,.2f} €".translate(str.maketrans(",.", ".,"))

    # The language of the request that downloads the PDF does not matter.
    assert user.client.get(f"/api/reports/{en['id']}/pdf", headers={**user.headers, **EL}).status_code == 200
    text = "\n".join(printed)
    assert not GREEK.search(text)
    for expected in ("Key figures", "Page 1 of", "vs previous period", "Data from 01/01/2026 to 30/06/2026",
                     "Filters: from 01/01/2026, to 30/06/2026", "724 rows", english_money):
        assert expected in text, expected
    assert re.search(r"^\d+(\.\d)?K$", text, re.M)

    printed.clear()
    assert user("GET", f"/reports/{el['id']}/pdf").status_code == 200
    text = "\n".join(printed)
    for expected in ("Βασικοί δείκτες", "Σελίδα 1 από", "από προηγ. περίοδο", "Δεδομένα από 01/01/2026 έως 30/06/2026",
                     "Φίλτρα: από 01/01/2026, έως 30/06/2026", "724 γραμμές", greek_money, " χιλ."):
        assert expected in text, expected

    # Reports from before the language was stored are Greek, and drawing one leaves the language as it was.
    printed.clear()
    old = {**en, "content": {k: v for k, v in en["content"].items() if k != "language"}}
    report.to_pdf(old)
    assert "Βασικοί δείκτες" in printed and language() == "en"


def test_ai_language():
    for code, name in ((None, "English"), ("el", "Greek")):
        set_language(code)
        claude, seen = FakeClient(Answer(answer="ok")), []
        Assistant(None, "m", claude).ask({}, "Ποια πόλη;")
        gemini(body=candidate('{"answer": "ok"}'), seen=seen).ask({}, "Ποια πόλη;")
        for prompt in (claude.calls[0]["system"], seen[0].content.decode()):
            assert "language of the user's question" in prompt and f"write in {name}." in prompt


def test_excel_sheet_name(user):
    path = f"/datasets/{user.upload('a' + chr(10) + '1').json()['id']}/export?format=xlsx"
    for headers, name in (({}, "Data"), (EL, "Δεδομένα")):
        reply = user.client.get("/api" + path, headers={**user.headers, **headers})
        assert reply.status_code == 200
        assert openpyxl.load_workbook(io.BytesIO(reply.content)).sheetnames == [name]
