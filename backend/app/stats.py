"""Statistics for the Data Explorer and Analytics pages."""
import numpy as np

from insightflow_db.language import t

from .convert import scalar
from .errors import BadData


def column(frame, columns, name, *types):
    match = next((c for c in columns if c["name"] == name), None)
    if match is None:
        raise BadData(t(f"Unknown column: {name}", f"Άγνωστη στήλη: {name}"))
    if types and match["type"] not in types:
        raise BadData(t(f"Column “{name}” does not have a suitable type", f"Η στήλη «{name}» δεν έχει κατάλληλο τύπο"))
    return frame[name]


def shape(frame):
    return {
        "rows": len(frame),
        "columns": len(frame.columns),
        "missing": int(frame.isna().sum().sum()),
        "duplicates": int(frame.duplicated().sum()) if len(frame) else 0,
    }


def summary(frame, columns):
    totals = shape(frame)
    details = []
    for info in columns:
        series, number = frame[info["name"]], info["type"] == "number"
        ordered = info["type"] != "category"
        details.append({
            "name": info["name"],
            "type": info["type"],
            "missing": int(series.isna().sum()),
            "unique": int(series.nunique()),
            "mean": scalar(series.mean()) if number else None,
            "median": scalar(series.median()) if number else None,
            "std": scalar(series.std()) if number else None,
            "min": scalar(series.min()) if ordered else None,
            "max": scalar(series.max()) if ordered else None,
        })
    return {"rows": totals["rows"], "columns": totals["columns"], "missing_total": totals["missing"],
            "duplicate_rows": totals["duplicates"], "column_stats": details}


def correlations(frame, columns):
    names = [c["name"] for c in columns if c["type"] == "number"]
    matrix = frame[names].corr().to_numpy() if names else []
    return {"columns": names, "matrix": [[scalar(v) for v in row] for row in matrix]}


def scatter(frame, columns, x, y, limit):
    points = np.column_stack([column(frame, columns, x, "number"), column(frame, columns, y, "number")])
    points = points[~np.isnan(points).any(axis=1)]
    total = len(points)
    if total > limit:
        chosen = np.random.default_rng(0).choice(total, limit, replace=False)
        points = points[np.sort(chosen)]
    return {"points": points.tolist(), "total": total}


def histogram(frame, columns, name, bins):
    values = column(frame, columns, name, "number").dropna().to_numpy()
    if not len(values):
        return {"bins": []}
    try:
        counts, edges = np.histogram(values, bins=bins)
    except ValueError:  # all values (almost) equal
        counts, edges = [len(values)], [values.min(), values.max()]
    return {"bins": [{"from": float(a), "to": float(b), "count": int(n)}
                     for a, b, n in zip(edges, edges[1:], counts)]}
