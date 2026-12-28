import csv
import io

import pandas as pd
import pytest
from openpyxl import load_workbook

from app.errors import BadData
from app.ingest import read_file, suggest_config, write_csv, write_xlsx


def read(text, encoding="utf-8"):
    _, columns, frame, percent = read_file("a.csv", text.encode(encoding))
    return {c["name"]: c["type"] for c in columns}, frame, columns, percent


def test_greek_excel_csv():
    types, frame, *_ = read("Ημ/νία;Πόλη;Ποσό\n31/12/2025;Αθήνα;1.234,50\n01/02/2026;Πάτρα;2,5\n", "cp1253")
    assert types == {"Ημ/νία": "date", "Πόλη": "category", "Ποσό": "number"}
    assert frame["Ποσό"].tolist() == [1234.5, 2.5]
    assert frame["Ημ/νία"][1] == pd.Timestamp("2026-02-01")


def test_us_numbers_and_month_first_dates():
    types, frame, *_ = read('d,n\n12/31/2025,"$1,234.50"\n01/02/2026,-3\n')
    assert types == {"d": "date", "n": "number"}
    assert frame["n"].tolist() == [1234.5, -3]
    assert frame["d"][1] == pd.Timestamp("2026-01-02")


def test_codes_stay_text_and_one_bad_value_is_not_lost():
    types, frame, *_ = read("zip,n,z\n01234,1,0.5\n10434,x,0\n")
    assert types == {"zip": "category", "n": "category", "z": "number"}
    assert frame["n"].tolist() == ["1", "x"]


def test_missing_headers_duplicates_and_empty_values():
    types, frame, *_ = read("a,a,\n1,,x\nN/A,2,y\n\n")
    assert list(types) == ["a", "a (2)", "Column 3"]
    assert frame["a"].isna().tolist() == [False, True]


def test_iso_datetime_with_zone():
    types, frame, *_ = read("t\n2026-01-01T10:00:00+02:00\n2026-01-02T10:00:00Z\n")
    assert types == {"t": "date"} and frame["t"][0] == pd.Timestamp("2026-01-01 08:00")


@pytest.mark.parametrize("content", [b"", b"a,b\n", b"a,b\n1,2\n1,2,3\n"])
def test_bad_csv(content):
    with pytest.raises(BadData):
        read_file("a.csv", content)


def test_bad_xlsx():
    with pytest.raises(BadData):
        read_file("a.xlsx", b"not a zip")


def test_xlsx():
    source = pd.DataFrame({"Ημ": pd.to_datetime(["2026-01-01", "2026-01-02"]), "n": [1, 2.5],
                           "Κωδ": ["A1", 7]})
    buffer = io.BytesIO()
    source.to_excel(buffer, index=False)
    file_type, columns, frame, _ = read_file("a.XLSX", buffer.getvalue())
    assert file_type == "xlsx" and [c["type"] for c in columns] == ["date", "number", "category"]
    assert frame["Κωδ"].tolist() == ["A1", "7"]


def test_suggested_config():
    _, frame, columns, percent = read(
        "id,Ημ,Έσοδα,Έκπτωση,Τεμ\n1,2026-01-01,10.5,5%,3\n2,2026-01-02,20,10%,9\n3,2026-01-03,30,20%,4\n")
    config = suggest_config(columns, frame, percent)
    assert config["date_column"] == "Ημ"
    assert [(k["column"], k["agg"], k["format"]) for k in config["kpis"]] == [
        (None, "count", "number"), ("Έσοδα", "sum", "currency"),
        ("Έκπτωση", "avg", "percent"), ("Τεμ", "sum", "number")]
    assert frame["Έκπτωση"].tolist() == [0.05, 0.1, 0.2]


@pytest.mark.parametrize("value,safe", [
    ("=1+1", False), ("@SUM(1)", False), ("+1+cmd|' /C calc'!A0", False), ("-A1", False),
    ("\t=1+1", False), ("\r=1+1", False), ("+1\n=1+1", False), ("+30 210 1234567", True),
    ("+30 (210) 123-4567", True), ("-5", True), ("-", True), ("Αθήνα", True), (-5.5, True), (None, True),
])
def test_csv_export_escapes_formulas(value, safe):
    text = b"".join(write_csv(["a"], [(value,)])).decode("utf-8-sig")
    cell = list(csv.reader(io.StringIO(text, newline="")))[1][0]
    assert cell == ("" if value is None else str(value) if safe else "'" + value)


def test_xlsx_export_never_contains_formulas():
    columns = [{"name": "a", "type": "category"}, {"name": "d", "type": "date"}]
    sheet = load_workbook(io.BytesIO(write_xlsx(columns, [("=1+1", "2026-01-02"), (None, None)]))).active
    assert sheet["A2"].data_type == "s" and sheet["A2"].value == "=1+1"
    assert sheet["B2"].value.isoformat().startswith("2026-01-02")


@pytest.mark.parametrize("name, agg, fmt", [
    ("Age", "avg", "number"), ("Unit price", "avg", "currency"), ("Μισθός", "avg", "currency"), ("Rooms", "avg", "number"),
    ("Total price", "sum", "currency"), ("Percentage", "sum", "number"), ("Quantity", "sum", "number"), ("Έσοδα", "sum", "currency")])
def test_suggested_calculation(name, agg, fmt):
    _, columns, frame, percent = read_file("a.csv", f"{name}\n5\n9\n2\n7\n".encode())
    kpi = suggest_config(columns, frame, percent)["kpis"][1]
    assert (kpi["agg"], kpi["format"]) == (agg, fmt)


def test_money_comes_first():
    _, columns, frame, percent = read_file("a.csv", b"Size,Rooms,Floor,Price\n50,2,1,100\n90,3,4,250\n70,1,2,180\n")
    assert [k["column"] for k in suggest_config(columns, frame, percent)["kpis"]] == [None, "Price", "Size", "Rooms"]
