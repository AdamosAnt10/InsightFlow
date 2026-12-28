"""Made-up sales, staff and stock data, with the same numbers on every run and in both languages."""
import math
import random
from datetime import date, timedelta

from .language import t


def columns():
    return [
        {"name": t("Date", "Ημερομηνία"), "type": "date"},
        {"name": t("City", "Πόλη"), "type": "category"},
        {"name": t("Product", "Προϊόν"), "type": "category"},
        {"name": t("Quantity", "Ποσότητα"), "type": "number"},
        {"name": t("Revenue", "Έσοδα"), "type": "number"},
        {"name": t("Cost", "Κόστος"), "type": "number"},
    ]


def config():
    revenue, cost = t("Revenue", "Έσοδα"), t("Cost", "Κόστος")
    return {
        "date_column": t("Date", "Ημερομηνία"),
        "kpis": [
            {"column": None, "agg": "count", "label": t("Orders", "Παραγγελίες"), "format": "number"},
            {"column": revenue, "agg": "sum", "label": t("Total revenue", "Σύνολο εσόδων"), "format": "currency"},
            {"column": cost, "agg": "sum", "label": t("Total cost", "Σύνολο κόστους"), "format": "currency"},
            {"column": revenue, "agg": "avg", "label": t("Average order", "Μέση παραγγελία"), "format": "currency"},
        ],
    }


def rows(start=date(2024, 12, 1), days=730):
    cities = {t("Athens", "Αθήνα"): 1.5, t("Thessaloniki", "Θεσσαλονίκη"): 1.1,
              t("Patras", "Πάτρα"): 0.8, t("Heraklion", "Ηράκλειο"): 0.7}
    products = [("Laptop", 900), (t("Monitor", "Οθόνη"), 220),
                (t("Keyboard", "Πληκτρολόγιο"), 45), (t("Headphones", "Ακουστικά"), 80)]
    rng = random.Random(42)
    for day in range(days):
        current = start + timedelta(days=day)
        season = 1 + 0.35 * math.cos(2 * math.pi * (current.timetuple().tm_yday - 350) / 365)
        trend = 1 + 0.3 * day / days
        for city, size in cities.items():
            product, price = rng.choice(products)
            quantity = max(1, round(rng.gauss(6, 1.5) * size * season * trend))
            if rng.random() < 0.003:
                quantity *= 12  # outlier
            revenue = round(quantity * price * rng.uniform(0.9, 1.1), 2)
            cost = round(revenue * rng.uniform(0.55, 0.75), 2)
            yield (current.isoformat(), city, product, float(quantity), revenue, cost)


def _config(date_column, *kpis):
    return {"date_column": date_column,
            "kpis": [dict(zip(("column", "agg", "label", "format"), kpi)) for kpi in kpis]}


def staff():
    """One row per employee and month: (columns, rows, config)."""
    month, employee, department = t("Month", "Μήνας"), t("Employee", "Εργαζόμενος"), t("Department", "Τμήμα")
    salary, hours, overtime = t("Salary", "Μισθός"), t("Hours", "Ώρες"), t("Overtime", "Υπερωρίες")
    departments = [(t("Production", "Παραγωγή"), 34, 1350), (t("Sales", "Πωλήσεις"), 22, 1600),
                   (t("Support", "Υποστήριξη"), 16, 1450), (t("Office", "Γραφείο"), 12, 1900)]
    rng = random.Random(7)
    people = [(name, round(rng.gauss(pay, pay * 0.12) / 10) * 10) for name, size, pay in departments for _ in range(size)]
    data = []
    for i in range(18):
        current = date(2025 + (5 + i) // 12, (5 + i) % 12 + 1, 1)
        busy = 1.5 if current.month in (11, 12) else 0.5 if current.month == 8 else 1
        for number, (name, pay) in enumerate(people, 1):
            worked = round(rng.gauss(160, 6) * (0.8 if current.month == 8 else 1))
            extra = max(0, round(rng.gauss(5 if name == departments[0][0] else 2, 3) * busy))
            data.append((current.isoformat(), f"{t('Employee', 'Εργαζόμενος')} {number:02}", name,
                         round(pay * (1.03 if current.year == 2026 else 1), 2), float(worked), float(extra)))
    return (
        [{"name": month, "type": "date"}, {"name": employee, "type": "category"}, {"name": department, "type": "category"},
         {"name": salary, "type": "number"}, {"name": hours, "type": "number"}, {"name": overtime, "type": "number"}],
        data,
        _config(month,
                (hours, "sum", t("Hours worked", "Ώρες εργασίας"), "number"),
                (overtime, "sum", t("Overtime hours", "Ώρες υπερωρίας"), "number"),
                (salary, "avg", t("Average salary", "Μέσος μισθός"), "currency"),
                (None, "count", t("Timesheets", "Μηνιαίες καταστάσεις"), "number")))


def stock():
    """One row per product and no dates: (columns, rows, config)."""
    product, category, supplier = t("Product", "Προϊόν"), t("Category", "Κατηγορία"), t("Supplier", "Προμηθευτής")
    items, unit, value = t("Items", "Τεμάχια"), t("Unit cost", "Κόστος μονάδας"), t("Stock value", "Αξία αποθέματος")
    categories = [(t("Tools", "Εργαλεία"), 96, 24), (t("Electrical", "Ηλεκτρολογικά"), 88, 15),
                  (t("Paint", "Χρώματα"), 70, 12), (t("Garden", "Κήπος"), 58, 18)]
    rng = random.Random(11)
    data = []
    for name, size, price in categories:
        for number in range(1, size + 1):
            amount, cost = max(0, round(rng.gauss(60, 28))), round(price * rng.uniform(0.4, 1.8), 2)
            data.append((f"{name} {number:03}", name, f"{t('Supplier', 'Προμηθευτής')} {rng.choice('AABBC')}",
                         float(amount), cost, round(amount * cost, 2)))
    return (
        [{"name": product, "type": "category"}, {"name": category, "type": "category"}, {"name": supplier, "type": "category"},
         {"name": items, "type": "number"}, {"name": unit, "type": "number"}, {"name": value, "type": "number"}],
        data,
        _config(None,
                (value, "sum", t("Stock value", "Αξία αποθέματος"), "currency"),
                (items, "sum", t("Items in stock", "Τεμάχια σε απόθεμα"), "number"),
                (unit, "avg", t("Average unit cost", "Μέσο κόστος μονάδας"), "currency"),
                (None, "count", t("Products", "Προϊόντα"), "number")))


def seed(db, user_id, kind="sales"):
    if kind == "staff":
        return db.create_dataset(user_id, t("Demo staff", "Demo προσωπικό"), *staff())
    if kind == "stock":
        return db.create_dataset(user_id, t("Demo stock", "Demo αποθήκη"), *stock())
    return db.create_dataset(user_id, t("Demo sales", "Demo πωλήσεις"), columns(), rows(), config())
