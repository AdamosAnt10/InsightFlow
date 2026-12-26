import pandas as pd
import pytest

from app.cleaning import RenameColumn, clean


@pytest.mark.parametrize("label,expected", [
    ("Σύνολο: Έσοδα", "Σύνολο: Τζίρος"),
    ("Μέσος όρος: Έσοδα", "Μέσος όρος: Τζίρος"),
    ("Total: Έσοδα", "Total: Τζίρος"),
    ("Average: Έσοδα", "Average: Τζίρος"),
    ("Έσοδα", "Τζίρος"),
    ("Τα Έσοδα μου", "Τα Έσοδα μου"),
])
def test_rename_updates_only_automatic_labels(label, expected):
    columns = [{"name": "Έσοδα", "type": "number"}, {"name": "Κόστος", "type": "number"}]
    config = {"date_column": None, "kpis": [
        {"column": "Έσοδα", "agg": "sum", "label": label, "format": "currency"},
        {"column": "Κόστος", "agg": "sum", "label": "Σύνολο: Έσοδα", "format": "currency"}]}
    step = RenameColumn(op="rename_column", column="Έσοδα", new_name="Τζίρος")
    _, _, result = clean(pd.DataFrame({"Έσοδα": [1.0], "Κόστος": [2.0]}), columns, config, [step])
    assert [(k["column"], k["label"]) for k in result["kpis"]] == [
        ("Τζίρος", expected), ("Κόστος", "Σύνολο: Έσοδα")]
    assert config["kpis"][0]["label"] == label
