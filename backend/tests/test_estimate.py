import numpy as np
import pandas as pd
import pytest

from app import estimate as module
from app.errors import BadData
from app.estimate import Estimator, ModelCache

COLUMNS = [{"name": "τ.μ.", "type": "number"}, {"name": "Περιοχή", "type": "category"},
           {"name": "id", "type": "number"}, {"name": "Ημ", "type": "date"}, {"name": "Τιμή", "type": "number"}]


def houses(count=400, noise=3000):
    rng = np.random.default_rng(1)
    size, area = rng.uniform(40, 160, count), rng.choice(["Κέντρο", "Προάστιο"], count)
    return pd.DataFrame({
        "τ.μ.": size, "Περιοχή": area.astype(object), "id": np.arange(count, dtype=float),
        "Ημ": pd.Timestamp("2026-01-01"),
        "Τιμή": 2000 * size + np.where(area == "Κέντρο", 50_000, 0) + rng.normal(0, noise, count)})


def test_learns_and_reports_an_honest_error():
    model = Estimator(houses(), COLUMNS, "Τιμή")
    info = model.describe()
    assert [f["name"] for f in info["features"]] == ["τ.μ.", "Περιοχή"] and info["skipped"] == ["id"]
    assert 2000 < info["metrics"]["mae"] < 4000 < info["metrics"]["baseline_mae"]
    assert sum(f["importance"] for f in info["features"]) == pytest.approx(1)
    assert info["features"][0]["importance"] > info["features"][1]["importance"] > 0
    result = model.estimate({"τ.μ.": 100, "Περιοχή": "Κέντρο"})
    assert result["value"] == pytest.approx(250_000, rel=0.02) and result["outside"] == []
    assert result["low"] < result["value"] < result["high"]
    assert model.estimate({"τ.μ.": 500})["outside"] == ["τ.μ."]  # an unknown area is allowed


def test_no_negative_prices():
    frame = pd.DataFrame({"a": np.arange(60) % 30 * 1.0, "y": np.maximum(0, np.arange(60) % 30 - 15) * 1.0, "z": range(60)})
    columns = [{"name": n, "type": "number"} for n in "ayz"]
    result = Estimator(frame, columns, "y", ["a"]).estimate({"a": -500})
    assert result["value"] >= 0 and result["low"] >= 0


def test_finds_what_a_line_cannot():
    rng = np.random.default_rng(2)
    a, b = rng.uniform(-1, 1, 600), rng.uniform(-1, 1, 600)
    frame = pd.DataFrame({"a": a, "b": b, "y": a * b * 100})
    info = Estimator(frame, [{"name": n, "type": "number"} for n in "aby"], "y").describe()["metrics"]
    assert info["mae"] < 0.4 * info["baseline_mae"]


def test_noise_is_not_presented_as_knowledge():
    frame = houses()
    frame["Τιμή"] = np.random.default_rng(3).normal(100, 10, len(frame))
    info = Estimator(frame, COLUMNS, "Τιμή").describe()["metrics"]
    assert info["mae"] > 0.95 * info["baseline_mae"]


def test_repeated_rows_do_not_help():
    rng = np.random.default_rng(4)
    frame = pd.DataFrame({"a": rng.normal(size=60), "y": rng.normal(size=60)})
    columns = [{"name": n, "type": "number"} for n in "ay"]
    repeated = Estimator(pd.concat([frame] * 10), columns, "y")
    assert repeated.rows == 60 and repeated.error == Estimator(frame, columns, "y").error


def test_gaps_and_limits(monkeypatch):
    frame = houses(60)
    frame.loc[::3, "τ.μ."] = np.nan
    frame.loc[::4, "Περιοχή"] = None
    frame.loc[:4, "Τιμή"] = np.nan
    model = Estimator(frame, COLUMNS, "Τιμή")
    assert model.rows == 55 and np.isfinite(model.estimate({})["value"])
    for values in ({"τ.μ.": "x"}, {"τ.μ.": float("nan")}, {"Περιοχή": "Άλλη"}, {"Περιοχή": 3.0}, {"Τιμή": 1.0}):
        with pytest.raises(BadData):
            model.estimate(values)
    names = houses(60).assign(**{"Περιοχή": [f"n{i}" for i in range(60)]})
    for bad, target, columns in ((houses(20), "Τιμή", None), (houses(60).assign(Τιμή=1.0), "Τιμή", None),
                                 (houses(60), "Περιοχή", None), (houses(60), "Τιμή", ["Τιμή"]),
                                 (houses(60), "Τιμή", ["Ημ"]), (houses(60), "nope", None),
                                 (names, "Τιμή", ["Περιοχή"])):
        with pytest.raises(BadData):
            Estimator(bad, COLUMNS, target, columns)
    monkeypatch.setattr(module, "MAX_ROWS", 40)
    assert Estimator(houses(60), COLUMNS, "Τιμή").rows == 40


def test_cache():
    cache, trained = ModelCache(2), []
    for key in "aabca":
        cache.get(key, lambda: trained.append(key))
    assert trained == ["a", "b", "c", "a"]


def test_api(user, other, demo):
    path = f"/datasets/{demo}/ml/estimate"
    body = {"target": "Έσοδα", "columns": ["Πόλη", "Προϊόν", "Ποσότητα"]}
    info = user.ok("POST", path + "/model", json=body)
    assert info["rows"] == 2920 and info["metrics"]["mae"] < 0.3 * info["metrics"]["baseline_mae"]
    values = {"Πόλη": "Αθήνα", "Προϊόν": "Laptop", "Ποσότητα": 5}
    result = user.ok("POST", path, json={**body, "values": values})
    assert result["value"] == pytest.approx(4500, rel=0.15)
    january = user.ok("POST", path + "/model", json={**body, "from": "2026-01-01", "to": "2026-01-31"})
    assert january["rows"] == 124
    for wrong in ({"target": "Πόλη"}, {}, {**body, "columns": []}, {**body, "filters": [{"column": "x", "value": "1"}]}):
        assert user("POST", path + "/model", json=wrong).status_code == 422
    assert user("POST", path, json={**body, "values": {"Πόλη": "Παρίσι"}}).status_code == 422
    for end, json in (("/model", body), ("", {**body, "values": values})):  # also when the model is in the cache
        assert other("POST", path + end, json=json).status_code == 404
