"""CSV/XLSX files to typed DataFrames, and back for export."""
import csv
import io
import re
import zipfile
from collections import Counter
from datetime import date, datetime

import pandas as pd
from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from insightflow_db.labels import automatic_label
from insightflow_db.language import t

from .convert import clean_text, detect
from .errors import BadData

MAX_UNPACKED = 300 * 1024 * 1024
EXCEL_MAX_ROWS = 1_048_575
ID_NAME = re.compile(r"(^|[\s_-])(id|code|zip|year|αα|α/α|τκ)([\s_-]|$)|κωδ|έτος|ετος|τηλ|phone|ταχ", re.I)
# Text a spreadsheet could run. "+30 210 1234567" and "-5" are harmless and stay as they are.
FORMULA = re.compile(r"[=@\t\r\n]|[+-](?![\d\s().-]*\Z)")
MONEY_NAME = re.compile(r"price|revenue|sales|cost|amount|income|profit|έσοδ|εσοδ|κόστ|κοστ|ποσό($|\s)|"
                        r"ποσο($|\s)|τιμή|τιμη|αξία|αξια|κέρδ|κερδ|τζίρ|τζιρ|πωλήσ|πωλησ|"
                        r"salary|wage|μισθ", re.I)
# Adding these up says nothing: the sum of ages or of prices per item. Their average does.
AVERAGE_NAME = re.compile(r"(^|[\s_-])(age|price|unit|rate|rating|score|salary|wage|size|height|temperature|rooms|sqm|m2|m²|"
                          r"τμ|τ\.μ\.?)([\s_.-]|$)|ηλικ|τιμή|τιμη|μισθ|βαθμ|θερμοκρ|εμβαδ|τετραγων|δωμάτ|δωματ|ύψος|υψος", re.I)
TOTAL_NAME = re.compile(r"total|sum|σύνολ|συνολ", re.I)


def _decode(content):
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        encodings = ["utf-16"]
    else:
        encodings = ["utf-8-sig", "cp1253"]  # cp1253: Greek Excel on Windows
    for encoding in encodings:
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise BadData(t("The encoding of the file was not recognised. Save it as CSV UTF-8", "Δεν αναγνωρίζεται η κωδικοποίηση του αρχείου. Αποθήκευσέ το ως CSV UTF-8"))


def _delimiter(text):
    lines = [line for line in text[:200_000].splitlines() if line.strip()][:30]
    best, best_score = ",", 0
    for delimiter in ";,\t|":
        widths = Counter(len(row) for row in csv.reader(lines, delimiter=delimiter) if row)
        width, hits = widths.most_common(1)[0]
        score = hits * width if width > 1 else 0
        if score > best_score:
            best, best_score = delimiter, score
    return best


def _read_csv(content):
    text = _decode(content)
    if not text.strip():
        raise BadData(t("The file is empty", "Το αρχείο είναι κενό"))
    try:
        delimiter = _delimiter(text)
        raw = pd.read_csv(io.StringIO(text), sep=delimiter, header=None, dtype=object,
                          keep_default_na=False, na_values=[], skipinitialspace=True)
    except (pd.errors.ParserError, pd.errors.EmptyDataError, csv.Error) as error:
        raise BadData(t("The CSV cannot be read: a row has the wrong number of columns", "Το CSV δεν διαβάζεται: κάποια γραμμή έχει λάθος πλήθος στηλών")) from error
    return raw, delimiter == ";"


def _read_xlsx(content):
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            if sum(item.file_size for item in archive.infolist()) > MAX_UNPACKED:
                raise BadData(t("The Excel file is too large", "Το αρχείο Excel είναι πολύ μεγάλο"))
        return pd.read_excel(io.BytesIO(content), header=None, dtype=object, engine="openpyxl")
    except BadData:
        raise
    except Exception as error:  # openpyxl raises many kinds of errors on broken files
        raise BadData(t("The Excel file cannot be read", "Το αρχείο Excel δεν διαβάζεται")) from error


def _headers(values):
    names, used = [], set()
    for i, value in enumerate(values, 1):
        base = "" if pd.isna(value) else " ".join(str(value).replace("\x00", "").split())
        base = base or t(f"Column {i}", f"Στήλη {i}")
        name, n = base, 2
        while name in used:
            name, n = f"{base} ({n})", n + 1
        used.add(name)
        names.append(name)
    return names


def _typed(series, prefer_comma):
    """Excel cells already have types; everything else is parsed as text."""
    filled = series.dropna()
    if len(filled):
        if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in filled):
            return "number", series.astype("float64").replace([float("inf"), float("-inf")], float("nan"))
        if all(isinstance(v, (datetime, date)) for v in filled):
            dates = pd.to_datetime(series, errors="coerce").astype("datetime64[us]").dt.floor("s")
            return "date", dates

    def text(value):
        if isinstance(value, datetime) and value == datetime(value.year, value.month, value.day):
            return value.date().isoformat()
        if isinstance(value, float) and value.is_integer():
            return str(int(value))
        return value

    return detect(clean_text(series.map(text, na_action="ignore")), prefer_comma)


def read_file(filename, content):
    """(file_type, columns, frame, percent_columns)"""
    file_type = filename.rsplit(".", 1)[-1].lower()
    raw, prefer_comma = _read_csv(content) if file_type == "csv" else (_read_xlsx(content), False)
    raw = raw.replace(r"^\s*$", None, regex=True).dropna(how="all").dropna(axis=1, how="all")
    if len(raw) < 2:
        raise BadData(t("The file needs a row of headers and at least one row of data", "Το αρχείο χρειάζεται μια γραμμή με τίτλους και τουλάχιστον μία γραμμή δεδομένων"))
    names = _headers(raw.iloc[0])
    body = raw.iloc[1:].reset_index(drop=True)
    columns, series, percent = [], {}, set()
    for i, name in enumerate(names):
        source = body.iloc[:, i]
        type_, series[name] = _typed(source, prefer_comma)
        columns.append({"name": name, "type": type_})
        if type_ == "number" and source.dropna().map(lambda v: str(v).strip().endswith("%")).all():
            percent.add(name)
    return file_type, columns, pd.DataFrame(series), percent


def suggest_config(columns, frame, percent=()):
    """First date column, the row count, and up to three number columns, money first."""
    dates = [c["name"] for c in columns if c["type"] == "date"]
    kpis = [{"column": None, "agg": "count", "label": automatic_label(None, "count"), "format": "number"}]
    for column in sorted(columns, key=lambda c: not MONEY_NAME.search(c["name"])):  # amounts of money first
        name = column["name"]
        if column["type"] != "number" or ID_NAME.search(name) or len(kpis) == 4:
            continue
        values = frame[name].dropna()
        if len(values) > 2 and (values.diff().dropna() == 1).all():
            continue  # 1, 2, 3, ... is a row number
        if name in percent:
            kpis.append({"column": name, "agg": "avg", "label": automatic_label(name, "avg"), "format": "percent"})
        else:
            fmt = "currency" if MONEY_NAME.search(name) else "number"
            agg = "avg" if AVERAGE_NAME.search(name) and not TOTAL_NAME.search(name) else "sum"
            kpis.append({"column": name, "agg": agg, "label": automatic_label(name, agg), "format": fmt})
    return {"date_column": dates[0] if dates else None, "kpis": kpis}


def write_csv(names, rows):
    """Yields UTF-8 chunks. The BOM makes Excel show Greek correctly."""
    def safe(value):  # stops spreadsheets from running a cell as a formula
        return "'" + value if isinstance(value, str) and FORMULA.match(value) else value

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    yield b"\xef\xbb\xbf"
    writer.writerow([safe(n) for n in names])
    for i, row in enumerate(rows, 1):
        writer.writerow([safe(v) for v in row])
        if i % 1000 == 0:
            yield buffer.getvalue().encode()
            buffer.seek(0)
            buffer.truncate()
    yield buffer.getvalue().encode()


def write_xlsx(columns, rows):
    book = Workbook(write_only=True)
    sheet = book.create_sheet(t("Data", "Δεδομένα"))

    def cell(value, is_date=False):
        if is_date and value is not None:
            moment = datetime.fromisoformat(value)
            if moment.year >= 1900:  # Excel has no earlier dates
                return moment if "T" in value else moment.date()
        if not isinstance(value, str):
            return value
        result = WriteOnlyCell(sheet, ILLEGAL_CHARACTERS_RE.sub("", value)[:32767])
        result.data_type = "s"  # text, never a formula
        return result

    dates = [c["type"] == "date" for c in columns]
    sheet.append([cell(c["name"]) for c in columns])
    for i, row in enumerate(rows, 1):
        if i > EXCEL_MAX_ROWS:
            raise BadData(t("Too many rows for Excel. Export to CSV instead", "Πολλές γραμμές για Excel. Κάνε εξαγωγή σε CSV"))
        sheet.append([cell(v, d) for v, d in zip(row, dates)])
    output = io.BytesIO()
    book.save(output)
    return output.getvalue()
