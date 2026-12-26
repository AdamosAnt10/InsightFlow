"""Data cleaning steps. Each one sees the result of the one before it."""
from typing import Annotated, Literal

import pandas as pd
from pydantic import BaseModel, ConfigDict, Field

from insightflow_db.labels import rename_label
from insightflow_db.language import t

from .convert import clean_text, convert, to_dates, to_numbers
from .errors import BadData
from .stats import column as pick

ColumnType = Literal["number", "date", "category"]


class _Step(BaseModel):
    model_config = ConfigDict(extra="forbid")


class DropDuplicates(_Step):
    op: Literal["drop_duplicates"]


class DropMissing(_Step):
    op: Literal["drop_missing"]
    columns: list[str] | None = None


class FillMissing(_Step):
    op: Literal["fill_missing"]
    column: str
    method: Literal["mean", "median", "mode"]


class RenameColumn(_Step):
    op: Literal["rename_column"]
    column: str
    new_name: str = Field(max_length=200)


class ChangeType(_Step):
    op: Literal["change_type"]
    column: str
    type: ColumnType


class DropColumn(_Step):
    op: Literal["drop_column"]
    column: str


class FilterRows(_Step):
    op: Literal["filter_rows"]
    column: str
    operator: Literal["eq", "ne", "gt", "gte", "lt", "lte", "contains"]
    value: str | float


Step = Annotated[
    DropDuplicates | DropMissing | FillMissing | RenameColumn | ChangeType | DropColumn | FilterRows,
    Field(discriminator="op"),
]


def _filter_mask(series, type_, step):
    if step.operator == "contains":
        if type_ != "category":
            raise BadData(t("“Contains” only works on text columns", "Το «περιέχει» ισχύει μόνο για στήλες κειμένου"))
        needle = str(step.value).casefold()
        return series.map(lambda v: isinstance(v, str) and needle in v.casefold()).astype(bool)
    if type_ == "category":
        if step.operator not in ("eq", "ne"):
            raise BadData(t("Greater/less than only works on numbers and dates", "Η σύγκριση μεγαλύτερο/μικρότερο ισχύει μόνο για αριθμούς και ημερομηνίες"))
        value = str(int(step.value)) if isinstance(step.value, float) and step.value.is_integer() else str(step.value)
    elif type_ == "number" and isinstance(step.value, float):
        value = step.value
    else:
        text = clean_text(pd.Series([str(step.value)], dtype=object))
        value = (to_numbers(text) if type_ == "number" else to_dates(text)).iloc[0]
        if pd.isna(value):
            raise BadData(t(f"Invalid filter value: {step.value}", f"Μη έγκυρη τιμή φίλτρου: {step.value}"))
    return getattr(series, {"gte": "ge", "lte": "le"}.get(step.operator, step.operator))(value).astype(bool)


def _apply(frame, types, config, step):
    if step.op == "drop_duplicates":
        return frame.drop_duplicates()
    if step.op == "drop_missing":
        for name in step.columns or []:
            pick(frame, _columns(types), name)
        return frame.dropna(subset=step.columns or None)

    name = step.column
    series = pick(frame, _columns(types), name)
    if step.op == "fill_missing":
        if step.method != "mode" and types[name] != "number":
            raise BadData(t("Mean and median only work on number columns", "Μέσος όρος και διάμεσος ισχύουν μόνο για στήλες αριθμών"))
        filled = series.dropna()
        if filled.empty:
            raise BadData(t(f"Column “{name}” has no values to fill from", f"Η στήλη «{name}» δεν έχει τιμές για να συμπληρωθεί"))
        value = filled.mode().iloc[0] if step.method == "mode" else getattr(filled, step.method)()
        return frame.assign(**{name: series.where(series.notna(), value)})
    if step.op == "rename_column":
        new = " ".join(step.new_name.replace("\x00", "").split())
        if not new:
            raise BadData(t("The new column name is empty", "Το νέο όνομα στήλης είναι κενό"))
        if new != name and new in types:
            raise BadData(t(f"There is already a column “{new}”", f"Υπάρχει ήδη στήλη «{new}»"))
        renamed = {new if k == name else k: v for k, v in types.items()}
        types.clear()
        types.update(renamed)
        if config["date_column"] == name:
            config["date_column"] = new
        for kpi in config["kpis"]:
            if kpi["column"] == name:
                kpi["column"] = new
                kpi["label"] = rename_label(kpi.get("label"), name, new)
        return frame.rename(columns={name: new})
    if step.op == "change_type":
        old, types[name] = types[name], step.type
        return frame.assign(**{name: convert(series, old, step.type)})
    if step.op == "drop_column":
        del types[name]
        # drop now, so that a later column with the same name is not mistaken for it
        config["kpis"] = [k for k in config["kpis"] if k["column"] != name]
        if config["date_column"] == name:
            config["date_column"] = None
        return frame.drop(columns=name)
    return frame[_filter_mask(series, types[name], step)]


def _columns(types):
    return [{"name": n, "type": t} for n, t in types.items()]


def clean(frame, columns, config, steps):
    """(frame, columns, config) after all steps. The input is not changed."""
    types = {c["name"]: c["type"] for c in columns}
    config = {"date_column": config.get("date_column"),
              "kpis": [dict(k) for k in config.get("kpis") or []]}
    for i, step in enumerate(steps, 1):
        try:
            frame = _apply(frame, types, config, step)
        except BadData as error:
            raise BadData(t(f"Step {i}: {error}", f"Βήμα {i}: {error}")) from None
    if frame.empty or not types:
        raise BadData(t("The cleaning leaves no data at all", "Ο καθαρισμός δεν αφήνει καθόλου δεδομένα"))
    if types.get(config["date_column"]) != "date":
        config["date_column"] = None
    config["kpis"] = [k for k in config["kpis"]
                      if k["agg"] == "count" or types.get(k["column"]) == "number"]
    return frame.reset_index(drop=True), _columns(types), config
