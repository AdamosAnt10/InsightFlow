"""Two years of made-up sales, with the same numbers on every run and in both languages."""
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


def seed(db, user_id):
    return db.create_dataset(user_id, t("Demo sales", "Demo πωλήσεις"), columns(), rows(), config())
