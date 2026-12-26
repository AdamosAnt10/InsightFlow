"""Saved reports: a snapshot of the numbers, and its PDF."""
import math
from datetime import datetime
from pathlib import Path

import pandas as pd
from fpdf import FPDF
from fpdf.enums import MethodReturnValue

from insightflow_db.labels import automatic_label
from insightflow_db.language import language, set_language, t

from .errors import BadData

FONTS = Path(__file__).parent / "fonts"
MAX_BARS = 10
MAX_GROUPS = 50
NAVY, BLUE, INK, MUTED = (20, 28, 54), (37, 125, 224), (23, 32, 58), (92, 103, 133)
LINE, WASH = (222, 228, 240), (243, 246, 253)


# --- snapshot ------------------------------------------------------------

def _measure(dataset):
    """The first KPI over a column, otherwise the number of rows."""
    for kpi in dataset.info["config"]["kpis"]:
        if kpi["column"] and kpi["agg"] != "count":
            name = t("Sum", "Άθροισμα") if kpi["agg"] == "sum" else t("Average", "Μέσος όρος")
            return {"y": kpi["column"], "agg": kpi["agg"]}, f"{name}: {kpi['column']}", kpi["format"]
    return {"y": None, "agg": "count"}, automatic_label(None, "count"), "number"


def _without_gaps(labels, values, interval, empty):
    """Periods without rows are missing from chart_data. A line would hide them."""
    known = dict(zip(labels, values))
    freq = "M" if interval == "month" else "D"
    index = pd.period_range(labels[0], labels[-1], freq=freq)
    if len(index) > 1000:
        return labels, values
    labels = list(index.strftime("%Y-%m" if interval == "month" else "%Y-%m-%d"))
    return labels, [known.get(label, empty) for label in labels]


def snapshot(dataset, scope):
    """Everything the report shows. Later changes to the dataset do not affect it."""
    def chart(x, interval="month", **measure):
        data = dataset.db.chart_data(dataset.user_id, dataset.id, x, interval=interval, **measure, **scope)
        return data["labels"], data["series"][0]["values"]

    rows = dataset.db.get_rows(dataset.user_id, dataset.id, page=1, page_size=1, **scope)["total"]
    if not rows:
        raise BadData(t("There is no data for these filters", "Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα"))
    measure, label, value_format = _measure(dataset)
    charts, period = [], None
    date_column = dataset.info["config"]["date_column"]
    if date_column:
        days = chart(date_column, "day", y=None, agg="count")[0]
        if days:
            period = [days[0], days[-1]]
            interval = "month" if len(pd.period_range(days[0][:7], days[-1][:7], freq="M")) >= 3 else "day"
            labels, values = _without_gaps(*chart(date_column, interval, **measure), interval,
                                           None if measure["agg"] == "avg" else 0)
            by = t("by month", "ανά μήνα") if interval == "month" else t("by day", "ανά ημέρα")
            charts.append({"kind": "line", "title": f"{label} {by}",
                           "format": value_format, "labels": labels, "values": values, "total": len(labels)})
    for column in dataset.columns:
        if column["type"] != "category" or sum(c["kind"] == "bar" for c in charts) == 3:
            continue
        labels, values = chart(column["name"], **measure)
        if not 2 <= len(labels) <= MAX_GROUPS:
            continue  # one value says nothing, and many may be names or codes
        ranked = sorted(((n, v) for n, v in zip(labels, values) if v is not None), key=lambda i: i[1], reverse=True)
        if ranked:
            charts.append({"kind": "bar", "title": f"{label} {t('by', 'ανά')} {column['name']}", "format": value_format,
                           "labels": [n for n, _ in ranked[:MAX_BARS]], "values": [v for _, v in ranked[:MAX_BARS]],
                           "total": len(ranked)})
    return {
        "language": language(),
        "rows": rows,
        "period": period,
        "scope": {"from": scope["date_from"], "to": scope["date_to"],
                  "filters": [{"column": c, "value": v} for c, v in scope["filters"]]},
        "kpis": dataset.db.compute_kpis(dataset.user_id, dataset.id, **scope),
        "charts": charts,
        "insights": None,
    }


# --- formats -------------------------------------------------------------

def _localized(text):
    """1,234.56 as it is written in the current language."""
    return t(text, text.replace(",", " ").replace(".", ",").replace(" ", "."))


def _number(value, decimals=2):
    text = f"{value:,.{decimals}f}"
    if decimals:
        text = text.rstrip("0").rstrip(".")
    return _localized(text)


def _value(value, kind):
    if value is None:
        return "–"
    if kind == "currency":
        text = _localized(f"{abs(value):,.2f}")
        return ("-" if value < 0 else "") + t(f"€{text}", f"{text} €")
    return f"{_number(value * 100, 1)}%" if kind == "percent" else _number(value)


def _short(value, kind):
    if kind == "percent":
        return _value(value, kind)
    for size, unit in ((1e9, t("B", " δισ.")), (1e6, t("M", " εκ.")), (1e4, t("K", " χιλ."))):
        if abs(value) >= size:
            return _number(value / (1000 if size == 1e4 else size), 1) + unit
    return _number(value)


def _axis(low, high):
    """Round values for the grid lines that cover low to high."""
    rough = (high - low) / 4
    size = 10 ** math.floor(math.log10(rough))
    step = next(m * size for m in (1, 2, 2.5, 5, 10) if m * size >= rough * 0.999)
    return [i * step for i in range(math.floor(low / step), math.ceil(high / step - 1e-9) + 1)]


def _day(label):
    return "/".join(reversed(label.split("-")))


# --- PDF -----------------------------------------------------------------

class _Report(FPDF):
    def __init__(self, title):
        super().__init__(format="A4")
        self.add_font("body", "", FONTS / "DejaVuSans.ttf")
        self.add_font("body", "B", FONTS / "DejaVuSans-Bold.ttf")
        self.set_title(title)
        self.set_creator("InsightFlow")
        self.set_margins(16, 16)
        self.c_margin = 0
        self.set_auto_page_break(True, 20)
        self.alias_nb_pages()
        self.add_page()

    def style(self, size, color=INK, bold=False):
        self.set_font("body", "B" if bold else "", size)
        self.set_text_color(*color)

    def header(self):
        if self.page_no() > 1:
            return
        self.set_fill_color(*NAVY)
        self.rect(0, 0, self.w, 22, style="F")
        for i, height in enumerate((4, 6, 8, 11)):
            self.set_fill_color(34 + i * 8, 180 - i * 25, 245)
            self.rect(16 + i * 3, 16.5 - height, 2.2, height, style="F")
        self.style(13, (255, 255, 255), True)
        self.text(31, 13.5, "InsightFlow")
        self.set_y(31)

    def footer(self):
        self.set_y(-14)
        self.style(8, MUTED)
        self.cell(0, 5, t(f"Page {self.page_no()} of {{nb}}", f"Σελίδα {self.page_no()} από {{nb}}"), align="R")

    def fit(self, text, width):
        """The text on one line, cut with … when it is too long."""
        text = " ".join(str(text).split())
        if self.get_string_width(text) <= width:
            return text
        while text and self.get_string_width(text + "…") > width:
            text = text[:-1]
        return text + "…"

    def paragraph(self, text, height=5.5, indent=0):
        self.set_x(self.l_margin + indent)
        self.multi_cell(self.epw - indent, height, str(text), align="L", new_x="LMARGIN", new_y="NEXT")

    def heading(self, text, needed):
        """needed: height of what has to stay on the same page."""
        self.ln(6)
        if self.will_page_break(needed + 9):
            self.add_page()
        self.style(12, INK, True)
        self.cell(0, 7, self.fit(text, self.epw), new_x="LMARGIN", new_y="NEXT")
        self.ln(2)

    def kpis(self, kpis):
        gap, height, per_row = 4, 23, 3
        width = (self.epw - gap * (per_row - 1)) / per_row
        for start in range(0, len(kpis), per_row):
            if self.will_page_break(height):
                self.add_page()
            top = self.y
            for i, kpi in enumerate(kpis[start:start + per_row]):
                left = self.l_margin + i * (width + gap)
                self.set_fill_color(*WASH)
                self.set_draw_color(*LINE)
                self.rect(left, top, width, height, style="DF", round_corners=True, corner_radius=2.5)
                self.style(8, MUTED)
                self.text(left + 4, top + 6.5, self.fit(kpi["label"], width - 8))
                self.style(12.5, INK, True)
                self.text(left + 4, top + 13.5, self.fit(_value(kpi["value"], kpi["format"]), width - 8))
                if kpi["change_pct"] is not None:
                    sign = "+" if kpi["change_pct"] > 0 else ""
                    self.style(6.5, MUTED)
                    change = f"{sign}{_value(kpi['change_pct'], 'percent')}"
                    self.text(left + 4, top + 19, self.fit(
                        f"{change} {t('vs previous period', 'από προηγ. περίοδο')}", width - 8))
            self.set_y(top + height + gap)

    def bars(self, chart):
        name_width, value_width, height = 42, 34, 7.5
        full = self.epw - name_width - value_width
        largest = max(max(chart["values"]), 0)
        smallest = min(min(chart["values"]), 0)
        scale = full / ((largest - smallest) or 1)
        zero = self.l_margin + name_width - smallest * scale
        for label, value in zip(chart["labels"], chart["values"]):
            top = self.y
            self.style(8.5)
            self.text(self.l_margin, top + 5, self.fit(label, name_width - 3))
            self.set_fill_color(*BLUE)
            length = max(abs(value) * scale, 0.3)
            self.rect(zero if value >= 0 else zero - length, top + 1.3, length, 5, style="F")
            self.set_xy(self.w - self.r_margin - value_width, top)
            self.cell(value_width, height, self.fit(_value(value, chart["format"]), value_width), align="R")
            self.set_y(top + height)
        if chart["total"] > len(chart["labels"]):
            self.style(8, MUTED)
            shown, total = len(chart["labels"]), chart["total"]
            self.cell(0, 6, t(f"The {shown} largest of {total} values.", f"Οι {shown} μεγαλύτερες από {total} τιμές."),
                      new_x="LMARGIN", new_y="NEXT")

    def line_chart(self, chart):
        values, labels = chart["values"], chart["labels"]
        known = [v for v in values if v is not None]
        top, height, left = self.y + 2, 52, self.l_margin + 22
        width = self.w - self.r_margin - left - 3
        low, high = min(min(known), 0), max(max(known), 0)
        if low == high:
            high = low + 1
        grid = _axis(low, high)
        low, high = grid[0], grid[-1]

        def place(i, value):
            x = left + (width * i / (len(values) - 1) if len(values) > 1 else width / 2)
            return x, top + height * (1 - (value - low) / (high - low))

        self.set_line_width(0.2)
        self.set_draw_color(*LINE)
        self.style(7, MUTED)
        for value in grid:
            y = place(0, value)[1]
            self.line(left, y, left + width, y)
            self.set_xy(self.l_margin, y - 2)
            self.cell(20, 4, _short(value, chart["format"]), align="R")
        shown = min(len(labels), 6)
        for i in sorted({round(k * (len(labels) - 1) / max(shown - 1, 1)) for k in range(shown)}):
            self.set_xy(place(i, low)[0] - 12, top + height + 1.5)
            self.cell(24, 4, _day(labels[i]), align="C")
        self.set_draw_color(*BLUE)
        self.set_fill_color(*BLUE)
        self.set_line_width(0.6)
        points = [None if v is None else place(i, v) for i, v in enumerate(values)]
        for before, after in zip(points, points[1:]):
            if before and after:
                self.line(*before, *after)
        for i, point in enumerate(points):
            alone = not any(points[max(i - 1, 0):i] + points[i + 1:i + 2])
            if point and (alone or len(points) <= 36):
                self.circle(*point, 0.8, style="F")
        self.set_line_width(0.2)
        self.set_y(top + height + 8)


def to_pdf(report):
    """In the language of the snapshot. Reports from before it was stored are Greek."""
    before = language()
    set_language(report["content"].get("language", "el"))
    try:
        return _draw(report)
    finally:
        set_language(before)


def _draw(report):
    content, scope = report["content"], report["content"]["scope"]
    pdf = _Report(report["title"])
    pdf.style(18, INK, True)
    pdf.paragraph(report["title"], 9)
    pdf.ln(1)
    pdf.style(9, MUTED)
    unit = t("row", "γραμμή") if content["rows"] == 1 else t("rows", "γραμμές")
    created = datetime.fromisoformat(report["created_at"]).astimezone()
    pdf.paragraph(f"{report['dataset_name']} · {_number(content['rows'], 0)} {unit} · {created:%d/%m/%Y}")
    if content["period"]:
        first, last = content["period"]
        pdf.paragraph(t(f"Data from {_day(first)} to {_day(last)}", f"Δεδομένα από {_day(first)} έως {_day(last)}"))
    chosen = [f"{t('from', 'από')} {_day(scope['from'])}"] if scope["from"] else []
    chosen += [f"{t('to', 'έως')} {_day(scope['to'])}"] if scope["to"] else []
    chosen += [f"{f['column']}: {f['value']}" for f in scope["filters"]]
    if chosen:
        pdf.paragraph(t("Filters: ", "Φίλτρα: ") + ", ".join(chosen))

    if content["kpis"]:
        pdf.heading(t("Key figures", "Βασικοί δείκτες"), 23)
        pdf.kpis(content["kpis"])
    if content["insights"]:
        pdf.heading(t("AI summary", "Σύνοψη από AI"), 20)
        pdf.style(9.5)
        pdf.paragraph(content["insights"]["summary"])
        for highlight in content["insights"]["highlights"]:
            pdf.ln(1.5)
            height = pdf.multi_cell(pdf.epw - 5, 5.5, highlight, align="L", dry_run=True,
                                    output=MethodReturnValue.HEIGHT)
            if pdf.will_page_break(min(height, 60)):
                pdf.add_page()
            pdf.text(pdf.l_margin, pdf.y + 4, "•")
            pdf.paragraph(highlight, indent=5)
        pdf.ln(1.5)
        pdf.style(8, MUTED)
        pdf.paragraph(t("This text was written by AI and may contain mistakes.", "Το κείμενο γράφτηκε από AI και μπορεί να έχει λάθη."))
    for chart in content["charts"]:
        line = chart["kind"] == "line"
        pdf.heading(chart["title"], 64 if line else 7.5 * len(chart["labels"]) + 6)
        (pdf.line_chart if line else pdf.bars)(chart)
    return bytes(pdf.output())
