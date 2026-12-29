"""Runs against a temporary PostgreSQL server that is deleted afterwards.

Your own databases are never touched and no password is needed.
"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
from insightflow_db import Conflict, Database, InvalidQuery, NotFound, database, demo

BIN = Path(os.environ.get("PG_BIN", r"C:\Program Files\PostgreSQL\18\bin"))
COLUMNS = [{"name": "Ημ", "type": "date"}, {"name": "Πόλη", "type": "category"},
           {"name": 'Ποσό"; DROP TABLE users;--', "type": "number"}]
AMOUNT = COLUMNS[2]["name"]
CONFIG = {"date_column": "Ημ", "kpis": [
    {"column": None, "agg": "count", "label": "N", "format": "number"},
    {"column": AMOUNT, "agg": "sum", "label": "S", "format": "currency"}]}
ROWS = [("2026-01-31", "Αθήνα", 10.0), ("2026-02-01", "Αθήνα", 20.0),
        ("2026-02-02T23:30:00", "Πάτρα", 40.0), ("2026-02-02", None, None), (None, "Βόλος", 5.0)]


def setUpModule():
    global tmp, dsn
    tmp = tempfile.mkdtemp(prefix="insightflow_test_")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    quiet = {"check": True, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    subprocess.run([BIN / "initdb", "-D", f"{tmp}/data", "-U", "postgres", "-A", "trust",
                    "-E", "UTF8", "--locale=C"], **quiet)
    subprocess.run([BIN / "pg_ctl", "-D", f"{tmp}/data", "-l", f"{tmp}/log", "-w",
                    "-o", f"-p {port} -c listen_addresses=127.0.0.1", "start"], **quiet)
    dsn = f"postgresql://postgres@127.0.0.1:{port}/postgres"


def tearDownModule():
    subprocess.run([BIN / "pg_ctl", "-D", f"{tmp}/data", "-m", "fast", "-w", "stop"],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    shutil.rmtree(tmp, ignore_errors=True)


class DatabaseTest(unittest.TestCase):
    def setUp(self):
        self.db = Database(dsn)
        self.addCleanup(self.db.close)
        with self.db._pool.connection() as conn:
            conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        self.db.migrate()
        self.user = self.db.create_user("Α", "A@example.com", "hash")["id"]
        self.other = self.db.create_user("Β", "b@example.com", "hash")["id"]

    def make(self, rows=ROWS, config=CONFIG):
        return self.db.create_dataset(self.user, "Δ", COLUMNS, rows, config)["id"]

    def tables(self):
        with self.db._pool.connection() as conn:
            return [r["tablename"] for r in conn.execute(
                r"SELECT tablename FROM pg_tables WHERE tablename LIKE 'ds\_%'")]

    def test_migrate_twice(self):
        self.db.migrate()

    def test_users(self):
        with self.assertRaises(Conflict):
            self.db.create_user("Γ", "a@EXAMPLE.com", "x")
        self.assertEqual(self.db.get_user_by_email("a@example.com")["password_hash"], "hash")
        self.assertEqual(self.db.get_user(self.user), {"id": self.user, "name": "Α", "email": "A@example.com"})
        self.assertIsNone(self.db.get_user(999))
        self.assertIsNone(self.db.get_user_by_email("none@example.com"))
        self.assertEqual(self.db.update_user(self.user, name="Νέο")["name"], "Νέο")
        self.assertEqual(self.db.get_user_by_email("a@example.com")["password_hash"], "hash")

    def test_dataset_crud(self):
        id = self.make()
        data = self.db.get_dataset(self.user, id)
        self.assertEqual((data["rows"], data["columns"], data["config"]), (5, COLUMNS, CONFIG))
        self.assertEqual(self.db.list_datasets(self.user), [data])
        self.assertEqual(self.db.update_dataset(self.user, id, name="Ν")["config"], CONFIG)
        self.assertEqual(self.db.update_dataset(self.user, id, config={})["config"],
                         {"date_column": None, "kpis": []})
        self.db.delete_dataset(self.user, id)
        self.assertEqual(self.tables(), [])
        with self.assertRaises(NotFound):
            self.db.get_dataset(self.user, id)

    def test_delete_user_removes_everything(self):
        self.make(); self.make()
        self.assertEqual(len(self.tables()), 2)
        self.db.delete_user(self.user)
        self.assertEqual(self.tables(), [])

    def test_other_user_gets_not_found(self):
        id = self.make()
        db, o = self.db, self.other
        for call in (lambda: db.get_dataset(o, id), lambda: db.update_dataset(o, id, name="x"),
                     lambda: db.delete_dataset(o, id), lambda: db.get_rows(o, id),
                     lambda: db.iter_rows(o, id), lambda: db.compute_kpis(o, id),
                     lambda: db.chart_data(o, id, "Ημ", agg="count"),
                     lambda: db.totals(o, id, [("count", None)]),
                     lambda: db.column_values(o, id, "Πόλη")):
            self.assertRaises(NotFound, call)
        self.assertEqual(db.list_datasets(o), [])
        self.assertEqual(db.get_dataset(self.user, id)["name"], "Δ")

    def test_failed_upload_leaves_nothing(self):
        def broken():
            yield ROWS[0]
            raise RuntimeError("bad file")
        self.assertRaises(RuntimeError, self.make, broken())
        for bad in [("2026-13-01", "x", 1.0)], [("2026-01-01", "x", float("nan"))], [("2026-01-01",)]:
            self.assertRaises(InvalidQuery, self.make, bad)
        self.assertEqual((self.db.list_datasets(self.user), self.tables()), ([], []))

    def test_rows(self):
        id = self.make()
        page = self.db.get_rows(self.user, id, page=2, page_size=2)
        self.assertEqual(page["total"], 5)
        self.assertEqual(page["items"][0], {"Ημ": "2026-02-02T23:30:00", "Πόλη": "Πάτρα", AMOUNT: 40.0})
        rows = list(self.db.iter_rows(self.user, id, "2026-02-01", "2026-02-02"))
        self.assertEqual([r[2] for r in rows], [20.0, 40.0, None])  # last day is whole
        self.assertEqual(rows[0], ("2026-02-01T00:00:00", "Αθήνα", 20.0))

    def test_filters(self):
        id = self.make()
        total = lambda *f: self.db.get_rows(self.user, id, filters=f)["total"]
        self.assertEqual(total(("Πόλη", "Αθήνα"), ("Πόλη", "Πάτρα")), 3)
        self.assertEqual(total(("Πόλη", "Αθήνα"), (AMOUNT, "20")), 1)
        self.assertEqual(total(("Ημ", "2026-02-02")), 2)
        self.assertEqual(total(("Πόλη", "' OR 1=1 --")), 0)
        self.assertRaises(InvalidQuery, total, ("άγνωστη", "1"))
        self.assertRaises(InvalidQuery, total, (AMOUNT, "abc"))
        self.assertEqual(self.db.column_values(self.user, id, "Πόλη"),
                         {"values": ["Αθήνα", "Βόλος", "Πάτρα"]})

    def test_kpis(self):
        id = self.make()
        kpis = self.db.compute_kpis(self.user, id, "2026-02-01", "2026-02-02")
        self.assertEqual([(k["value"], k["change_pct"]) for k in kpis], [(3, 2.0), (60.0, 5.0)])
        kpis = self.db.compute_kpis(self.user, id)
        self.assertEqual([(k["value"], k["change_pct"]) for k in kpis], [(5, None), (75.0, None)])
        kpis = self.db.compute_kpis(self.user, id, "2020-01-01", "2020-01-02")
        self.assertEqual([(k["value"], k["change_pct"]) for k in kpis], [(0, None), (None, None)])
        self.assertRaises(InvalidQuery, self.db.compute_kpis, self.user, id, "2026-02-02", "2026-02-01")

    def test_totals(self):
        id = self.make()
        wanted = [("count", None), ("sum", AMOUNT), ("avg", AMOUNT), ("count", "Πόλη")]
        total = lambda *a, **k: self.db.totals(self.user, id, *a, **k)["values"]
        kpis = [k["value"] for k in self.db.compute_kpis(self.user, id)]
        self.assertEqual(total(wanted)[:2], kpis)
        self.assertEqual(total(wanted[:2], date_from="2026-02-01", date_to="2026-02-02"), [3, 60.0])
        self.assertEqual(total(wanted[:3], date_from="2020-01-01", date_to="2020-01-02"), [0, None, None])
        for bad in (("max", AMOUNT), ("sum", "Πόλη"), ("sum", None), ("sum", "λείπει")):
            self.assertRaises(InvalidQuery, total, [bad])
        # Empty cells: skipped by sum, avg and count(column), counted by count(None).
        self.assertEqual(total(wanted), [5, 75.0, 18.75, 4])
        self.assertEqual(total(wanted[:2], filters=[("Πόλη", "Αθήνα"), ("Πόλη", "Πάτρα")]), [3, 70.0])
        self.assertEqual(total(wanted[:2], filters=[("Πόλη", "' OR 1=1 --")]), [0, None])
        self.assertRaises(InvalidQuery, total, wanted, filters=[("λείπει", "1")])
        for bad in (("sum", "c2"), ("sum", 'c2") FROM users --'), ("sum(c2), count", None)):
            self.assertRaises(InvalidQuery, total, [bad])
        self.assertEqual(self.db.totals(self.user, self.make([]), []), {"values": []})

    def test_totals_without_date_column(self):
        id = self.make(config={})
        self.assertEqual(self.db.totals(self.user, id, [("count", None), ("sum", AMOUNT)],
                                        "2026-02-01", "2026-02-02"), {"values": [5, 75.0]})

    def test_totals_match_monthly_chart(self):
        data = demo.seed(self.db, self.user)
        id, (day, *_, revenue, cost) = data["id"], [c["name"] for c in data["columns"]]
        first, last = (self.db.chart_data(self.user, id, day, agg="count")["labels"][i] for i in (40, -40))
        for column in (revenue, cost):
            for period in ((None, None), (first, last)):  # the second cuts months in half
                total = self.db.totals(self.user, id, [("sum", column)], *period)["values"][0]
                chart = self.db.chart_data(self.user, id, day, column, interval="month",
                                           date_from=period[0], date_to=period[1])
                self.assertAlmostEqual(sum(chart["series"][0]["values"]), total, places=2)

    def test_chart(self):
        id = self.make()
        chart = lambda *a, **k: self.db.chart_data(self.user, id, *a, **k)
        self.assertEqual(chart("Ημ", AMOUNT, interval="month"),
                         {"labels": ["2026-01", "2026-02"], "series": [{"name": AMOUNT, "values": [10.0, 60.0]}]})
        grouped = chart("Ημ", AMOUNT, interval="month", group_by="Πόλη")
        self.assertIn({"name": "Πάτρα", "values": [None, 40.0]}, grouped["series"])
        self.assertIn("(empty)", chart("Πόλη", agg="count")["labels"])
        for bad in ((AMOUNT,), ("Πόλη", "Ημ"), ("Πόλη",)):
            self.assertRaises(InvalidQuery, chart, *bad)
        self.assertRaises(InvalidQuery, chart, "Ημ", AMOUNT, "max")

    def test_config_is_checked(self):
        id = self.make()
        for bad in ({"date_column": "Πόλη"}, {"kpis": [{"column": "Πόλη", "agg": "sum"}]},
                    {"kpis": [{"column": "λείπει", "agg": "count"}]}, {"kpis": [{"column": None, "agg": "sum"}]}):
            self.assertRaises(InvalidQuery, self.db.update_dataset, self.user, id, config=bad)
            self.assertRaises(InvalidQuery, self.make, ROWS, bad)

    def clean(self, parent, name="Κ", **kwargs):
        cleaning = {"steps": [{"op": "drop_duplicates"}], "before": {"rows": 5}, "after": {"rows": 4}}
        return self.db.create_dataset(self.user, name, COLUMNS, ROWS[:4], CONFIG, file_type="xlsx",
                                      parent_id=parent, cleaning=cleaning, **kwargs)

    def test_upgrade_keeps_existing_data(self):
        with self.db._pool.connection() as conn:
            conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
            conn.execute("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, "
                         "applied_at TIMESTAMPTZ NOT NULL DEFAULT now())")
            conn.execute((database.MIGRATIONS / "001_init.sql").read_text(encoding="utf-8"))
            conn.execute("INSERT INTO schema_migrations (name) VALUES ('001_init.sql')")
            conn.execute("INSERT INTO users (name, email, password_hash) VALUES ('Α', 'a', 'h')")
            conn.execute("INSERT INTO datasets (user_id, name, config) VALUES (1, 'Π', '{}')")
        self.db.migrate()
        old = self.db.get_dataset(1, 1)
        self.assertEqual((old["name"], old["file_type"], old["parent_id"]), ("Π", "csv", None))

    def test_cleaned_versions(self):
        id = self.make()
        self.assertEqual(self.db.get_dataset(self.user, id)["file_type"], "csv")
        first = self.clean(id)
        self.assertEqual((first["file_type"], first["parent_id"]), ("xlsx", id))
        second, sibling = self.clean(first["id"])["id"], self.clean(id)["id"]
        ids = lambda d: [h["dataset_id"] for h in self.db.cleaning_history(self.user, d)]
        self.assertEqual(ids(id), [sibling, second, first["id"]])
        self.assertEqual(ids(second), [second, first["id"]])
        entry = self.db.cleaning_history(self.user, first["id"])[-1]
        self.assertEqual(set(entry), {"dataset_id", "name", "steps", "before", "after", "created_at"})
        self.assertEqual(entry["after"], {"rows": 4})
        self.db.delete_dataset(self.user, id)
        self.assertIsNone(self.db.get_dataset(self.user, first["id"])["parent_id"])

    def test_cleaned_version_rejects_bad_input(self):
        id = self.make()
        foreign = self.db.create_dataset(self.other, "Ξ", COLUMNS, ROWS)["id"]
        self.assertRaises(NotFound, self.clean, foreign)
        self.assertRaises(NotFound, self.db.cleaning_history, self.other, id)
        self.assertRaises(InvalidQuery, self.db.create_dataset, self.user, "x", COLUMNS, ROWS,
                          file_type="pdf")
        self.assertEqual(len(self.tables()), 2)

    def test_clean_while_streaming_parent(self):
        id = self.make()
        rows = self.db.iter_rows(self.user, id)
        copy = self.db.create_dataset(self.user, "Κ", COLUMNS, rows, parent_id=id)
        self.assertEqual(copy["rows"], 5)

    def test_activity_and_overview(self):
        empty = {"total_datasets": 0, "total_rows": 0, "total_analyses": 0, "recent_activity": []}
        self.assertEqual(self.db.overview(self.user), empty)
        id = self.make(); self.clean(id)
        log = self.db.log_activity
        self.assertTrue(log(self.user, "upload", id, "Δ"))
        self.assertTrue(log(self.user, "analysis", id, "Δ"))
        self.assertFalse(log(self.user, "analysis", id, "Δ"))
        with self.db._pool.connection() as conn:
            conn.execute("UPDATE activity SET created_at = created_at - interval '1 day'")
        self.assertTrue(log(self.user, "analysis", id, "Δ"))
        view = self.db.overview(self.user)
        self.assertEqual([view[k] for k in ("total_datasets", "total_rows", "total_analyses")], [2, 9, 2])
        self.db.delete_dataset(self.user, id)
        self.assertTrue(log(self.user, "delete", None, "Δ"))
        view = self.db.overview(self.user, limit=2)
        self.assertEqual([a["kind"] for a in view["recent_activity"]], ["delete", "analysis"])
        self.assertEqual((view["recent_activity"][1]["dataset_id"], view["total_analyses"]), (None, 2))
        self.assertEqual(self.db.overview(self.other), empty)
        self.assertRaises(InvalidQuery, log, self.user, "other", None, "Δ")
        self.assertRaises(NotFound, log, 999, "delete", None, "Δ")
        self.assertRaises(NotFound, log, self.other, "upload", view["recent_activity"][0]["id"], "Δ")

    def test_reports(self):
        id = self.make()
        content = {"kpis": [{"value": 1.5}], "charts": [], "insights": None}
        report = self.db.create_report(self.user, id, "Τίτλος", content)
        self.assertEqual((report["dataset_name"], report["content"]), ("Δ", content))
        self.assertEqual(self.db.get_report(self.user, report["id"]), report)
        self.assertEqual(self.db.list_reports(self.user),
                         [{k: v for k, v in report.items() if k != "content"}])
        self.assertEqual(self.db.list_reports(self.other), [])
        for call in (self.db.get_report, self.db.delete_report):
            self.assertRaises(NotFound, call, self.other, report["id"])
        self.assertRaises(NotFound, self.db.create_report, self.other, id, "x", {})
        self.db.delete_dataset(self.user, id)
        self.assertIsNone(self.db.get_report(self.user, report["id"])["dataset_id"])
        self.db.delete_report(self.user, report["id"])
        self.assertRaises(NotFound, self.db.get_report, self.user, report["id"])

    def test_threads(self):
        id, errors = self.make(), []
        def work():
            try:
                for _ in range(10):
                    self.db.compute_kpis(self.user, id)
                    list(self.db.iter_rows(self.user, id))
            except Exception as error:
                errors.append(error)
        threads = [threading.Thread(target=work) for _ in range(20)]
        [t.start() for t in threads]; [t.join() for t in threads]
        self.assertEqual(errors, [])

    def test_demo(self):
        data = demo.seed(self.db, self.user)
        self.assertEqual(data["rows"], 2920)
        chart = self.db.chart_data(self.user, data["id"], "Date", "Revenue", interval="month")
        self.assertEqual(len(chart["labels"]), 24)


if __name__ == "__main__":
    unittest.main()
