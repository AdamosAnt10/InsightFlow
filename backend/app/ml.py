"""Forecast, anomalies and segments with scikit-learn.

scikit-learn is imported on first use: it takes most of the start-up time on a small server.
"""
import math

import numpy as np
import pandas as pd

from insightflow_db.language import t

from .convert import rows_from_frame, scalar
from .errors import BadData
from .stats import column as pick

FREQUENCY = {"day": "D", "month": "M"}
LABEL = {"day": "%Y-%m-%d", "month": "%Y-%m"}
MIN_PERIODS = {"day": 14, "month": 6}
DEFAULT_PERIODS = {"day": 30, "month": 6}
MAX_PERIODS = {"day": 180, "month": 24}
MAX_HISTORY = 20_000


def _features(index, interval, history):
    """Trend plus seasonality, as far as the length of the history supports it."""
    step = np.arange(len(index), dtype=float)
    features = [step]
    if interval == "month":
        angle, orders = 2 * np.pi * index.month / 12, 2 if history >= 24 else 1 if history >= 12 else 0
    else:
        angle, orders = 2 * np.pi * index.day_of_year / 365.25, 2 if history >= 540 else 0
        features += [(index.day_of_week == day).astype(float) for day in range(6)] if history >= 21 else []
    for k in range(1, orders + 1):
        features += [np.sin(k * angle), np.cos(k * angle)]
    return np.column_stack(features)


def _fit_predict(values, index, interval):
    """Trains on the known part of values, predicts for the whole index."""
    from sklearn.linear_model import Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    known = ~np.isnan(values)
    features = _features(index, interval, int(known.sum()))
    model = make_pipeline(StandardScaler(), Ridge(alpha=1.0))
    model.fit(features[:len(values)][known], values[known])
    return model.predict(features)


def forecast(chart, interval, agg, periods, first_day=None, last_day=None):
    """chart: result of chart_data over dates. first/last_day: range of the data.

    A half-finished first or last month would look like a drop in sales, so it
    is left out of training, and the last one is predicted as well.
    """
    periods = periods or DEFAULT_PERIODS[interval]
    if not 1 <= periods <= MAX_PERIODS[interval]:
        raise BadData(t(f"A forecast can cover 1 to {MAX_PERIODS[interval]} periods", f"Η πρόβλεψη μπορεί να καλύψει από 1 έως {MAX_PERIODS[interval]} περιόδους"))
    freq = FREQUENCY[interval]
    if not chart["labels"]:
        raise BadData(t("There is no data to forecast", "Δεν υπάρχουν δεδομένα για πρόβλεψη"))
    known = pd.Series(chart["series"][0]["values"], dtype="float64",
                      index=pd.PeriodIndex(chart["labels"], freq=freq))
    if known.index[-1].ordinal - known.index[0].ordinal >= MAX_HISTORY:
        raise BadData(t("The dates cover too long a period for a daily forecast", "Οι ημερομηνίες καλύπτουν υπερβολικά μεγάλο διάστημα για πρόβλεψη ανά ημέρα"))
    actual = known.reindex(pd.period_range(known.index[0], known.index[-1], freq=freq))
    if agg != "avg":
        actual = actual.fillna(0.0)  # no rows in a period means a total of zero

    train = actual.copy()
    if interval == "month" and agg != "avg":
        if first_day is not None and pd.Timestamp(first_day).day > 4:
            train.iloc[0] = np.nan
        if last_day is not None and pd.Timestamp(last_day).day < train.index[-1].days_in_month - 3:
            train = train.iloc[:-1]
    count = int(train.notna().sum())
    if count < MIN_PERIODS[interval]:
        unit = t("months", "μήνες") if interval == "month" else t("days", "ημέρες")
        raise BadData(t(f"A forecast needs at least {MIN_PERIODS[interval]} complete periods ({unit})", f"Η πρόβλεψη χρειάζεται τουλάχιστον {MIN_PERIODS[interval]} ολόκληρες περιόδους ({unit})"))

    index = pd.period_range(train.index[0], actual.index[-1] + periods, freq=freq)
    history = train.to_numpy()
    fitted = _fit_predict(history, index, interval)
    errors = (history - fitted[:len(history)])[~np.isnan(history)]

    # Error on the most recent periods, which the model did not see.
    held_out = min(periods, len(history) // 4)
    mae = None
    if held_out and np.count_nonzero(~np.isnan(history[:-held_out])) >= 4:
        past = history[:-held_out]
        missed = history[-held_out:] - _fit_predict(past, index[:len(history)], interval)[-held_out:]
        missed = missed[~np.isnan(missed)]
        if len(missed):
            mae = float(np.abs(missed).mean())
            errors = np.concatenate([errors, missed])

    ahead = np.arange(1, len(index) - len(history) + 1)
    margin = 1.96 * math.sqrt(float(np.mean(errors ** 2))) * np.sqrt(1 + ahead / len(history))
    predicted = fitted[len(history):]
    lower, upper = predicted - margin, predicted + margin
    if np.nanmin(history) >= 0:
        predicted, lower, upper = (np.maximum(v, 0) for v in (predicted, lower, upper))

    before = [None] * len(history)
    return {
        "labels": list(index.strftime(LABEL[interval])),
        "actual": [scalar(v) for v in actual] + [None] * (len(index) - len(actual)),
        "predicted": before + predicted.tolist(),
        "lower": before + lower.tolist(),
        "upper": before + upper.tolist(),
        "metrics": {"mae": mae},
    }


def anomalies(frame, columns, name, limit):
    """Values far outside the usual range, ranked by an isolation forest."""
    from sklearn.ensemble import IsolationForest

    values = pick(frame, columns, name, "number").dropna()
    if len(values) < 20:
        raise BadData(t("At least 20 values are needed to find unusual ones", "Χρειάζονται τουλάχιστον 20 τιμές για εντοπισμό ανωμαλιών"))
    low, high = values.quantile([0.25, 0.75])
    spread = high - low
    if spread > 0:
        unusual = (values < low - 3 * spread) | (values > high + 3 * spread)
    else:  # at least half of the values are identical
        unusual = (values - values.mean()).abs() > 4 * values.std()
    if not unusual.any():
        return {"items": [], "total": 0}
    forest = IsolationForest(random_state=0).fit(values.to_numpy().reshape(-1, 1))
    found = values[unusual]
    ranked = pd.DataFrame({
        "score": -forest.score_samples(found.to_numpy().reshape(-1, 1)),
        "distance": (found - values.median()).abs(),
    }, index=found.index).sort_values(["score", "distance"], ascending=False)
    top = ranked.head(limit)
    names = [c["name"] for c in columns]
    rows = rows_from_frame(frame.loc[top.index], columns)
    return {"items": [{"row": dict(zip(names, row)), "score": float(score)}
                      for row, score in zip(rows, top["score"])],
            "total": len(found)}


def segments(frame, columns, names, k=None):
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score
    from sklearn.preprocessing import StandardScaler

    names = list(dict.fromkeys(names))
    for name in names:
        pick(frame, columns, name, "number")
    data = frame[names].dropna()
    if len(data) < 10:
        raise BadData(t("At least 10 rows without missing values are needed to make segments", "Χρειάζονται τουλάχιστον 10 γραμμές χωρίς κενά για ομαδοποίηση"))
    distinct = len(data.drop_duplicates())
    if distinct < (k or 2):
        raise BadData(t("There are too few different values for that many segments", "Οι διαφορετικές τιμές είναι πολύ λίγες για τόσες ομάδες"))
    scaled = StandardScaler().fit_transform(data)

    def fit(count):
        return KMeans(count, n_init=5, random_state=0).fit_predict(scaled)

    if k:
        labels = fit(k)
    else:
        best = -2.0
        for count in range(2, min(6, distinct - 1, len(data) - 1) + 1):
            candidate = fit(count)
            score = silhouette_score(scaled, candidate, sample_size=min(2000, len(data)), random_state=0)
            if score > best:
                best, labels = score, candidate
        if best == -2.0:
            labels = fit(2)
    groups = sorted((group for _, group in data.groupby(labels)), key=len, reverse=True)
    return {"segments": [{"id": i, "size": len(g), "averages": {n: scalar(g[n].mean()) for n in names}}
                         for i, g in enumerate(groups, 1)]}


