import numpy as np
import pandas as pd
import pytest

from app import ml
from app.errors import BadData

COLUMNS = [{"name": "a", "type": "number"}, {"name": "b", "type": "number"}]


def chart(labels, values):
    return {"labels": list(labels), "series": [{"name": "y", "values": list(values)}]}


def months(count, start="2024-01"):
    return list(pd.period_range(start, periods=count, freq="M").strftime("%Y-%m"))


def test_forecast_follows_trend_and_season():
    t = np.arange(42)
    values = 1000 + 10 * t + 200 * np.sin(2 * np.pi * t / 12)
    result = ml.forecast(chart(months(36), values[:36]), "month", "sum", 6)
    assert {len(result[k]) for k in ("labels", "actual", "predicted", "lower", "upper")} == {42}
    assert np.allclose(result["predicted"][36:], values[36:], rtol=0.08)
    assert all(lo <= p <= up for lo, p, up in
               zip(result["lower"][36:], result["predicted"][36:], result["upper"][36:]))
    assert result["predicted"][:36] == [None] * 36 and result["metrics"]["mae"] is not None


def test_unfinished_month_is_not_a_drop():
    values = [100.0] * 11 + [10.0]
    result = ml.forecast(chart(months(12), values), "month", "sum", 2, "2024-01-01", "2024-12-04")
    assert result["actual"][11] == 10 and result["predicted"][11] == pytest.approx(100, abs=1)
    assert len(result["labels"]) == 14


def test_gaps_are_zero_for_sums_and_unknown_for_averages():
    labels = months(12)
    del labels[5]
    assert ml.forecast(chart(labels, [5.0] * 11), "month", "sum", 1)["actual"][5] == 0
    average = ml.forecast(chart(labels, [5.0] * 11), "month", "avg", 1)
    assert average["actual"][5] is None and average["predicted"][-1] == pytest.approx(5)


def test_forecast_limits():
    with pytest.raises(BadData):
        ml.forecast(chart(months(4), [1, 2, 3, 4]), "month", "sum", 3)
    with pytest.raises(BadData):
        ml.forecast(chart(months(12), [1.0] * 12), "month", "sum", 500)
    with pytest.raises(BadData):
        ml.forecast(chart(["0001-01-01", "2026-01-01"], [1, 1]), "day", "sum", 3)


def test_anomalies():
    rng = np.random.default_rng(0)
    frame = pd.DataFrame({"a": rng.normal(100, 5, 300), "b": 1.0})
    assert ml.anomalies(frame, COLUMNS, "a", 10) == {"items": [], "total": 0}
    frame.loc[[7, 9], "a"] = [900, 300]
    result = ml.anomalies(frame, COLUMNS, "a", 1)
    assert result["total"] == 2 and result["items"][0]["row"]["a"] == 900
    assert ml.anomalies(frame, COLUMNS, "b", 10)["total"] == 0


def test_segments():
    rng = np.random.default_rng(0)
    frame = pd.DataFrame({"a": np.concatenate([rng.normal(1, 1, 30), rng.normal(50, 1, 15)]),
                          "b": rng.normal(2, 1, 45)})
    result = ml.segments(frame, COLUMNS, ["a"])["segments"]
    assert [s["size"] for s in result] == [30, 15]
    assert result[1]["averages"]["a"] == pytest.approx(50, abs=1)
    assert len(ml.segments(frame, COLUMNS, ["a", "b"], 3)["segments"]) == 3
    with pytest.raises(BadData):
        ml.segments(frame.assign(a=1.0), COLUMNS, ["a"])
