"""Two years of made-up sales, the same on every run."""
import math
import random
from datetime import date, timedelta

NAME = "Demo πωλήσεις"
COLUMNS = [
    {"name": "Ημερομηνία", "type": "date"},
    {"name": "Πόλη", "type": "category"},
    {"name": "Προϊόν", "type": "category"},
    {"name": "Ποσότητα", "type": "number"},
    {"name": "Έσοδα", "type": "number"},
    {"name": "Κόστος", "type": "number"},
]
CONFIG = {
    "date_column": "Ημερομηνία",
    "kpis": [
        {"column": None, "agg": "count", "label": "Παραγγελίες", "format": "number"},
        {"column": "Έσοδα", "agg": "sum", "label": "Σύνολο εσόδων", "format": "currency"},
        {"column": "Κόστος", "agg": "sum", "label": "Σύνολο κόστους", "format": "currency"},
        {"column": "Έσοδα", "agg": "avg", "label": "Μέση παραγγελία", "format": "currency"},
    ],
}
CITIES = {"Αθήνα": 1.5, "Θεσσαλονίκη": 1.1, "Πάτρα": 0.8, "Ηράκλειο": 0.7}
PRODUCTS = {"Laptop": 900, "Οθόνη": 220, "Πληκτρολόγιο": 45, "Ακουστικά": 80}


def rows(start=date(2024, 12, 1), days=730):
    rng = random.Random(42)
    for day in range(days):
        current = start + timedelta(days=day)
        season = 1 + 0.35 * math.cos(2 * math.pi * (current.timetuple().tm_yday - 350) / 365)
        trend = 1 + 0.3 * day / days
        for city, size in CITIES.items():
            product, price = rng.choice(list(PRODUCTS.items()))
            quantity = max(1, round(rng.gauss(6, 1.5) * size * season * trend))
            if rng.random() < 0.003:
                quantity *= 12  # outlier
            revenue = round(quantity * price * rng.uniform(0.9, 1.1), 2)
            cost = round(revenue * rng.uniform(0.55, 0.75), 2)
            yield (current.isoformat(), city, product, float(quantity), revenue, cost)


def seed(db, user_id):
    return db.create_dataset(user_id, NAME, COLUMNS, rows(), CONFIG)
