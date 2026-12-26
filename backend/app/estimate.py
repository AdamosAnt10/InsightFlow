"""Estimates one number column from the others. Needs no dates."""
import math
import threading
from collections import OrderedDict

import numpy as np
import pandas as pd

from insightflow_db.language import t

from .errors import BadData
from .ingest import ID_NAME
from .stats import column as pick

MIN_ROWS = 30
MAX_ROWS = 5000  # a random sample above this
MAX_FEATURES = 20
MAX_CATEGORIES = 50


class ModelCache:
    """Rows of a dataset never change, so a trained model stays valid."""

    def __init__(self, size=8):
        self._models, self._size, self._lock = OrderedDict(), size, threading.Lock()

    def get(self, key, train):
        with self._lock:
            if key in self._models:
                self._models.move_to_end(key)
                return self._models[key]
        model = train()
        with self._lock:
            self._models[key] = model
            while len(self._models) > self._size:
                self._models.popitem(last=False)
        return model


def _is_id(name, values):
    """1, 2, 3, ... or a name such as order_id says nothing about the target."""
    return bool(ID_NAME.search(name)) or (len(values) > 2 and bool((values.diff().dropna() == 1).all()))


def _features(frame, columns, target, names):
    """(usable columns with what the form needs, names left out)"""
    automatic = names is None
    if automatic:
        names = [c["name"] for c in columns if c["name"] != target and c["type"] != "date"]
    types = {c["name"]: c["type"] for c in columns}
    used, skipped = [], []
    for name in dict.fromkeys(names):
        values = pick(frame, columns, name, "number", "category").dropna()
        if name == target:
            raise BadData(t("The column to estimate cannot also be one of the inputs", "Η στήλη που εκτιμάται δεν μπορεί να είναι και στα στοιχεία"))
        number = types[name] == "number"
        unusable = values.nunique() < 2 or (not number and values.nunique() > MAX_CATEGORIES)
        if unusable or len(used) == MAX_FEATURES or (automatic and number and _is_id(name, values)):
            skipped.append(name)
        elif number:
            used.append({"name": name, "type": "number", "min": float(values.min()), "max": float(values.max()),
                         "typical": float(values.median())})
        else:
            options = values.value_counts().index.tolist()
            used.append({"name": name, "type": "category", "options": options, "typical": options[0]})
    if not used:
        raise BadData(t("No column can be used for the estimate. "
                        "Text columns with more than 50 different values do not count",
                        "Δεν υπάρχει στήλη που να μπορεί να χρησιμοποιηθεί για την εκτίμηση. "
                        "Στήλες κειμένου με πάνω από 50 διαφορετικές τιμές δεν μετράνε"))
    return used, skipped


class Estimator:
    def __init__(self, frame, columns, target, names=None):
        pick(frame, columns, target, "number")
        frame = frame.drop_duplicates()  # a copy of a row would make the test too easy
        frame = frame[frame[target].notna()]
        if len(frame) < MIN_ROWS:
            raise BadData(t(f"At least {MIN_ROWS} different rows with a value in column “{target}” are needed", f"Χρειάζονται τουλάχιστον {MIN_ROWS} διαφορετικές γραμμές με τιμή στη στήλη «{target}»"))
        if frame[target].nunique() < 3:
            raise BadData(t(f"Column “{target}” has too few different values", f"Η στήλη «{target}» έχει πολύ λίγες διαφορετικές τιμές"))
        if len(frame) > MAX_ROWS:
            frame = frame.sample(MAX_ROWS, random_state=0)
        self.target, self.rows = target, len(frame)
        self.floor = 0.0 if frame[target].min() >= 0 else -math.inf  # no negative prices
        self.features, self.skipped = _features(frame, columns, target, names)
        self._train(self._encode(frame), frame[target].to_numpy())

    def _encode(self, frame):
        """Numbers as they are, categories as codes. Empty and unknown values become NaN."""
        encoded = {}
        for f in self.features:
            values = frame[f["name"]]
            if f["type"] == "category":
                values = values.map({option: i for i, option in enumerate(f["options"])})
            encoded[f["name"]] = values.astype("float64").to_numpy()
        return pd.DataFrame(encoded)

    def _candidates(self):
        from sklearn.compose import ColumnTransformer
        from sklearn.ensemble import HistGradientBoostingRegressor
        from sklearn.impute import SimpleImputer
        from sklearn.linear_model import Ridge
        from sklearn.pipeline import make_pipeline
        from sklearn.preprocessing import OneHotEncoder, StandardScaler

        numbers = [f["name"] for f in self.features if f["type"] == "number"]
        categories = [f["name"] for f in self.features if f["type"] == "category"]
        prepare = ColumnTransformer([
            ("numbers", make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True),
                                      StandardScaler()), numbers),
            ("categories", OneHotEncoder(handle_unknown="ignore", sparse_output=False), categories),
        ])
        return [
            lambda: make_pipeline(prepare, Ridge(alpha=1.0)),
            lambda: HistGradientBoostingRegressor(
                max_iter=80, min_samples_leaf=min(20, max(3, self.rows // 20)), early_stopping=False,
                categorical_features=categories or None, random_state=0),
        ]

    def _train(self, x, y):
        """Tests a linear and a tree model on rows they have not seen, and keeps the better one."""
        from sklearn.base import clone
        from sklearn.model_selection import KFold

        folds = list(KFold(5 if len(y) < 1000 else 3, shuffle=True, random_state=0).split(x))
        best = None
        for create in self._candidates():
            errors = np.empty(len(y))
            for train, test in folds:
                model = clone(create()).fit(x.iloc[train], y[train])
                errors[test] = np.abs(model.predict(x.iloc[test]) - y[test])
            if best is None or errors.mean() < best[0].mean():
                best = errors, create, model
        errors, create, model = best
        guess = np.empty(len(y))
        for train, test in folds:
            guess[test] = np.abs(y[train].mean() - y[test])
        self.error, self.baseline = float(errors.mean()), float(guess.mean())
        self.margin = float(np.quantile(errors, 0.8))
        self._importance(model, x.iloc[test], y[test])
        self.model = clone(create()).fit(x, y)

    def _importance(self, model, x, y):
        """How much worse the model gets when the values of one column are shuffled."""
        x, y, rng = x.iloc[:500], y[:500], np.random.default_rng(0)
        base = np.abs(model.predict(x) - y).mean()
        harm = []
        for f in self.features:
            shuffled, worse = x.copy(), []
            for _ in range(3):
                shuffled[f["name"]] = rng.permutation(x[f["name"]].to_numpy())
                worse.append(np.abs(model.predict(shuffled) - y).mean() - base)
            harm.append(max(float(np.mean(worse)), 0.0))
        total = sum(harm)
        for f, h in zip(self.features, harm):
            f["importance"] = h / total if total else 0.0

    def describe(self):
        return {"target": self.target, "rows": self.rows, "features": self.features, "skipped": self.skipped,
                "metrics": {"mae": self.error, "baseline_mae": self.baseline, "margin": self.margin}}

    def estimate(self, values):
        """Columns that are missing or None count as unknown."""
        known = {f["name"]: f for f in self.features}
        row, outside = {}, []
        for name, value in values.items():
            if name not in known:
                raise BadData(t(f"Unknown column: {name}", f"Άγνωστη στήλη: {name}"))
        for name, f in known.items():
            value = values.get(name)
            if value is not None and f["type"] == "number":
                if isinstance(value, str) or not math.isfinite(value):
                    raise BadData(t(f"Column “{name}” needs a number", f"Η στήλη «{name}» χρειάζεται αριθμό"))
                if not f["min"] <= value <= f["max"]:
                    outside.append(name)
            elif value is not None and value not in f["options"]:
                raise BadData(t(f"Column “{name}” has no value “{value}”", f"Η τιμή «{value}» δεν υπάρχει στη στήλη «{name}»"))
            row[name] = [value]
        result = float(self.model.predict(self._encode(pd.DataFrame(row, dtype=object)))[0])
        result = max(result, self.floor)
        return {"value": result, "low": max(result - self.margin, self.floor), "high": result + self.margin, "outside": outside}
