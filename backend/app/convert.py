"""Text to number/date conversion, and DataFrame <-> insightflow_db rows."""
import math
import re

import numpy as np
import pandas as pd

MISSING = {"", "-", "na", "n/a", "#n/a", "nan", "null", "none"}
# 1,234.56 and 1.234,56
DOT_DECIMAL = re.compile(r"[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?([eE][+-]?\d{1,3})?")
COMMA_DECIMAL = re.compile(r"[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?")
LEADING_ZERO = re.compile(r"[+-]?0\d")  # codes such as 00123, phones, postcodes
DATE_FORMATS = [
    "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%Y/%m/%d", "%m/%d/%Y", "%d/%m/%y",
    "%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%d-%m-%Y %H:%M", "%d-%m-%Y %H:%M:%S",
    "%Y/%m/%d %H:%M", "%Y/%m/%d %H:%M:%S", "%m/%d/%Y %H:%M", "%m/%d/%Y %H:%M:%S",
]
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?")


def objects(values, index):
    """A plain object column. Series.map would guess a text type and turn None into NaN."""
    return pd.Series(list(values), index=index, dtype=object)


def clean_text(series):
    """Strips text and turns the usual markers for 'empty' into None."""
    text = (None if pd.isna(v) else str(v).strip() for v in series)
    return objects((None if v is None or v.lower() in MISSING else v for v in text), series.index)


def _parse_number(text, comma_decimal):
    text = re.sub(r"[\s\u00a0\u202f€$£]", "", text)
    percent = text.endswith("%")
    text = text.removesuffix("%")
    pattern = COMMA_DECIMAL if comma_decimal else DOT_DECIMAL
    if not pattern.fullmatch(text):
        return None
    text = text.replace(".", "").replace(",", ".") if comma_decimal else text.replace(",", "")
    value = float(text) / (100 if percent else 1)
    return value if math.isfinite(value) else None


def to_numbers(text, prefer_comma=False):
    """Uses the one decimal style that fits most values. Others become NaN."""
    best = None
    for comma in (prefer_comma, not prefer_comma):
        parsed = pd.Series([None if v is None else _parse_number(v, comma) for v in text],
                           index=text.index, dtype="float64")
        if best is None or parsed.count() > best.count():
            best = parsed
    return best


def to_dates(text):
    """Uses the one date format that fits most values. Others become NaT."""
    iso = objects((v if v is not None and ISO_DATE.fullmatch(v) else None for v in text), text.index)
    best = pd.to_datetime(iso, format="ISO8601", errors="coerce", utc=True).dt.tz_localize(None)
    for fmt in DATE_FORMATS:
        if best.count() == text.count():
            break
        parsed = pd.to_datetime(text, format=fmt, errors="coerce")
        if parsed.count() > best.count():
            best = parsed
    return best.astype("datetime64[us]").dt.floor("s")


def detect(text, prefer_comma=False):
    """(type, converted series). A type is used only if every value fits it."""
    filled = text.dropna()
    if filled.empty:
        return "category", text
    if not any(LEADING_ZERO.match(v) and not re.match(r"[+-]?0[.,]", v) for v in filled):
        numbers = to_numbers(text, prefer_comma)
        if numbers.count() == len(filled):
            return "number", numbers
    if to_dates(filled.head(50)).notna().all():
        dates = to_dates(text)
        if dates.count() == len(filled):
            return "date", dates
    return "category", text


def convert(series, old_type, new_type):
    """Explicit type change. What cannot be converted becomes empty."""
    if old_type == new_type:
        return series
    if new_type == "category":
        return as_text(series, old_type)
    if old_type != "category":  # number <-> date has no meaningful conversion
        empty = np.nan if new_type == "number" else pd.NaT
        dtype = "float64" if new_type == "number" else "datetime64[us]"
        return pd.Series(empty, index=series.index, dtype=dtype)
    text = clean_text(series)
    return to_numbers(text) if new_type == "number" else to_dates(text)


def as_text(series, type_):
    if type_ == "number":
        return objects(
            (None if pd.isna(v) else str(int(v)) if v == int(v) and abs(v) < 1e15 else str(v) for v in series),
            series.index)
    if type_ == "date":
        return date_text(series)
    return series


def date_text(series):
    """ISO text, with a time part only if some value has one."""
    has_time = bool((series.dropna().dt.normalize() != series.dropna()).any())
    fmt = "%Y-%m-%dT%H:%M:%S" if has_time else "%Y-%m-%d"
    return objects((None if pd.isna(v) else v.strftime(fmt) for v in series), series.index)


def scalar(value):
    """A JSON-safe value: no NaN, no NumPy types."""
    if value is None or pd.isna(value):
        return None
    if isinstance(value, pd.Timestamp):
        return value.isoformat() if value != value.normalize() else value.date().isoformat()
    if isinstance(value, (float, np.floating)):
        return float(value) if math.isfinite(value) else None
    if isinstance(value, np.integer):
        return int(value)
    return value


def frame_from_rows(rows, columns):
    names = [c["name"] for c in columns]
    frame = pd.DataFrame(list(rows), columns=names, dtype=object)
    for column in columns:
        name = column["name"]
        if column["type"] == "number":
            frame[name] = frame[name].astype("float64")
        elif column["type"] == "date":
            frame[name] = pd.to_datetime(frame[name], format="ISO8601").astype("datetime64[us]")
        else:
            frame[name] = objects(frame[name], frame.index)
    return frame


def rows_from_frame(frame, columns):
    """Tuples with None for empty cells, as create_dataset wants them."""
    values = []
    for column in columns:
        series = frame[column["name"]]
        if column["type"] == "date":
            series = date_text(series)
        values.append([None if pd.isna(v) else v for v in series.tolist()])
    return list(zip(*values))
