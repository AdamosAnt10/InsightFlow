"""Names the app gives to KPIs by itself, in both languages.

They are stored with the dataset, so one written in the other language is translated on the way out.
"""
from .language import t

ROW_COUNT = ("Row count", "Πλήθος γραμμών")
PREFIXES = {"sum": ("Total: ", "Σύνολο: "), "avg": ("Average: ", "Μέσος όρος: ")}


def _variants(column, agg):
    if column is None:
        return ROW_COUNT if agg == "count" else ()
    return tuple(prefix + column for prefix in PREFIXES.get(agg, ()))


def automatic_label(column, agg):
    """In the current language. A count of one column is called like the column."""
    variants = _variants(column, agg)
    return t(*variants) if variants else column


def translated(kpi):
    """The KPI with its label in the current language, unless the user wrote the label."""
    if kpi["label"] in _variants(kpi["column"], kpi["agg"]):
        return {**kpi, "label": automatic_label(kpi["column"], kpi["agg"])}
    return kpi


def rename_label(label, old, new):
    """The label after a column gets a new name. Labels the user wrote stay as they are."""
    for prefix in (*PREFIXES["sum"], *PREFIXES["avg"], ""):
        if label == prefix + old:
            return prefix + new
    return label
