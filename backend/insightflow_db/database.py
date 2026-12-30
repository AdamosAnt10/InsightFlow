"""PostgreSQL storage for InsightFlow. All SQL of the application lives here."""
import math
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from .labels import automatic_label, translated
from .language import t

MIGRATIONS = Path(__file__).parent / "migrations"
SQL_TYPES = {"number": "DOUBLE PRECISION", "date": "TIMESTAMP", "category": "TEXT"}
AGGREGATES = {"sum", "avg", "count"}
FORMATS = {"number", "currency", "percent"}
INTERVALS = {"day": "YYYY-MM-DD", "month": "YYYY-MM"}
FILE_TYPES = {"csv", "xlsx"}
ACTIVITY_KINDS = {"upload", "clean", "analysis", "report", "delete"}
MAX_COLUMNS = 400  # keeps every row inside one 8 KB PostgreSQL page


class DatabaseError(Exception):
    pass


class NotFound(DatabaseError):
    pass


class Conflict(DatabaseError):
    pass


class InvalidQuery(DatabaseError):
    pass


def _iso(moment):
    return moment.astimezone(timezone.utc).isoformat()


def _with_iso_date(row):
    return {**row, "created_at": _iso(row["created_at"])}


def _parse_day(value):
    if value is None or value == "":
        return None
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise InvalidQuery(t(f"Invalid date: {value}", f"Μη έγκυρη ημερομηνία: {value}")) from None


def _parse_moment(value):
    try:
        moment = datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise InvalidQuery(t(f"Invalid date: {value}", f"Μη έγκυρη ημερομηνία: {value}")) from None
    if moment.tzinfo:
        raise InvalidQuery(t(f"The date must not have a time zone: {value}", f"Η ημερομηνία δεν πρέπει να έχει ζώνη ώρας: {value}"))
    return moment


def _parse_number(value):
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise InvalidQuery(t(f"Invalid number: {value}", f"Μη έγκυρος αριθμός: {value}")) from None
    if not math.isfinite(number):
        raise InvalidQuery(t(f"Invalid number: {value}", f"Μη έγκυρος αριθμός: {value}"))
    return number


class _Dataset:
    """A dataset's metadata plus the SQL pieces built from it."""

    def __init__(self, row, columns):
        self.row = row
        self.columns = columns
        self.by_name = {c["name"]: c for c in columns}
        self.table = sql.Identifier(f"ds_{row['id']}")

    def column(self, name, *types):
        column = self.by_name.get(name)
        if column is None:
            raise InvalidQuery(t(f"Unknown column: {name}", f"Άγνωστη στήλη: {name}"))
        if types and column["type"] not in types:
            raise InvalidQuery(t(f"Column “{name}” does not have a suitable type", f"Η στήλη «{name}» δεν έχει κατάλληλο τύπο"))
        return column

    @staticmethod
    def ident(column):
        return sql.Identifier(f"c{column['position']}")

    def output(self, column):
        """Column as it leaves the database: dates become ISO text."""
        if column["type"] != "date":
            return self.ident(column)
        fmt = 'YYYY-MM-DD"T"HH24:MI:SS' if column["has_time"] else "YYYY-MM-DD"
        return sql.SQL("to_char({}, {})").format(self.ident(column), sql.Literal(fmt))

    def outputs(self):
        return sql.SQL(", ").join(self.output(c) for c in self.columns)

    def where(self, date_from=None, date_to=None, filters=None):
        """date_from/date_to are dates; both ends are inclusive.

        They are ignored when the dataset has no date_column configured.
        """
        parts, params = [], []
        date_column = self.row["config"].get("date_column")
        if date_column and (date_from or date_to):
            ident = self.ident(self.column(date_column, "date"))
            if date_from:
                parts.append(sql.SQL("{} >= %s::timestamp").format(ident))
                params.append(date_from)
            if date_to:
                parts.append(sql.SQL("{} < %s::date + 1").format(ident))
                params.append(date_to)
        grouped = {}
        for name, value in filters or []:
            grouped.setdefault(name, []).append(value)
        for name, values in grouped.items():
            column = self.column(name)
            ident = self.ident(column)
            if column["type"] == "number":
                values = [_parse_number(v) for v in values]
                cast = "{} = ANY(%s::float8[])"
            elif column["type"] == "date":
                values = [_parse_moment(v).date() for v in values]
                cast = "{}::date = ANY(%s::date[])"
            else:
                values = [str(v) for v in values]
                cast = "{} = ANY(%s::text[])"
            parts.append(sql.SQL(cast).format(ident))
            params.append(values)
        if not parts:
            return sql.SQL(""), params
        return sql.SQL(" WHERE ") + sql.SQL(" AND ").join(parts), params

    def aggregate(self, agg, column_name):
        if agg not in AGGREGATES:
            raise InvalidQuery(t(f"Unknown calculation: {agg}", f"Άγνωστος υπολογισμός: {agg}"))
        if column_name is None:
            if agg != "count":
                raise InvalidQuery(t("A sum or average needs a column", "Χρειάζεται στήλη για άθροισμα ή μέσο όρο"))
            return sql.SQL("count(*)")
        types = () if agg == "count" else ("number",)
        column = self.column(column_name, *types)
        return sql.SQL("{}({})").format(sql.SQL(agg), self.ident(column))

    def check_config(self, config):
        """Validates a config and returns it with every key present."""
        if not isinstance(config, dict):
            raise InvalidQuery(t("Invalid settings", "Μη έγκυρες ρυθμίσεις"))
        date_column = config.get("date_column")
        if date_column is not None:
            self.column(date_column, "date")
        kpis = []
        for kpi in config.get("kpis") or []:
            name, agg = kpi.get("column"), kpi.get("agg")
            self.aggregate(agg, name)
            fmt = kpi.get("format") or "number"
            if fmt not in FORMATS:
                raise InvalidQuery(t(f"Unknown KPI format: {fmt}", f"Άγνωστη μορφή KPI: {fmt}"))
            label = kpi.get("label") or name or automatic_label(name, agg)
            kpis.append({"column": name, "agg": agg, "label": label, "format": fmt})
        return {"date_column": date_column, "kpis": kpis}

    def public(self):
        return {
            "id": self.row["id"],
            "name": self.row["name"],
            "rows": self.row["row_count"],
            "columns": [{"name": c["name"], "type": c["type"]} for c in self.columns],
            "config": {**self.row["config"], "kpis": [translated(k) for k in self.row["config"].get("kpis", [])]},
            "created_at": _iso(self.row["created_at"]),
            "file_type": self.row["file_type"],
            "parent_id": self.row["parent_id"],
        }


class Database:
    """Thread-safe: create one per process and call close() on shutdown."""

    def __init__(self, dsn, max_connections=10):
        self._pool = ConnectionPool(
            dsn, min_size=1, max_size=max_connections, open=False,
            # A hosted database drops idle connections when it goes to sleep.
            check=self._check_connection,
            kwargs={"row_factory": dict_row},
        )
        try:
            self._pool.open(wait=True, timeout=30)
        except BaseException:
            self._pool.close()
            raise

    def _check_connection(self, conn):
        """One dead connection usually means all are dead. The pool would find them one by one, waiting longer each time."""
        try:
            ConnectionPool.check_connection(conn)
        except Exception:
            self._pool.check()
            raise

    def close(self):
        self._pool.close()

    def size(self):
        """Bytes on disk for the whole database."""
        with self._connection() as conn:
            return conn.execute("SELECT pg_database_size(current_database()) AS size").fetchone()["size"]

    @contextmanager
    def _connection(self):
        """One transaction: commits on success, rolls back on any error."""
        try:
            with self._pool.connection() as conn:
                yield conn
        except psycopg.errors.UndefinedTable:
            raise NotFound(t("Dataset not found", "Το dataset δεν βρέθηκε")) from None  # deleted meanwhile
        except psycopg.errors.ForeignKeyViolation:
            raise NotFound(t("User or dataset not found", "Ο χρήστης ή το dataset δεν βρέθηκε")) from None
        except psycopg.DataError as error:
            raise InvalidQuery(t("Invalid value", "Μη έγκυρη τιμή")) from error

    def migrate(self):
        """Applies pending migrations. Safe to run on every start."""
        with self._pool.connection() as conn:
            conn.execute("SELECT pg_advisory_xact_lock(727274)")
            conn.execute(
                "CREATE TABLE IF NOT EXISTS schema_migrations ("
                "name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
            )
            done = {r["name"] for r in conn.execute("SELECT name FROM schema_migrations")}
            for path in sorted(MIGRATIONS.glob("*.sql")):
                if path.name not in done:
                    conn.execute(path.read_text(encoding="utf-8"))
                    conn.execute("INSERT INTO schema_migrations (name) VALUES (%s)", [path.name])

    # --- users -----------------------------------------------------------

    def create_user(self, name, email, password_hash):
        try:
            with self._connection() as conn:
                return conn.execute(
                    "INSERT INTO users (name, email, password_hash) VALUES (%s, %s, %s) "
                    "RETURNING id, name, email",
                    [name, email.strip(), password_hash],
                ).fetchone()
        except psycopg.errors.UniqueViolation:
            raise Conflict(t("An account with this email already exists", "Υπάρχει ήδη λογαριασμός με αυτό το email")) from None

    def get_user(self, user_id):
        """Returns None when there is no such user."""
        with self._connection() as conn:
            return conn.execute(
                "SELECT id, name, email FROM users WHERE id = %s", [user_id]
            ).fetchone()

    def get_user_by_email(self, email):
        """The only call that returns password_hash. None when not found."""
        with self._connection() as conn:
            return conn.execute(
                "SELECT id, name, email, password_hash FROM users WHERE lower(email) = lower(%s)",
                [email.strip()],
            ).fetchone()

    def update_user(self, user_id, name=None, password_hash=None):
        with self._connection() as conn:
            user = conn.execute(
                "UPDATE users SET name = COALESCE(%s, name), "
                "password_hash = COALESCE(%s, password_hash) "
                "WHERE id = %s RETURNING id, name, email",
                [name, password_hash, user_id],
            ).fetchone()
        if user is None:
            raise NotFound(t("User not found", "Ο χρήστης δεν βρέθηκε"))
        return user

    def delete_user(self, user_id):
        """Also deletes the user's datasets."""
        with self._connection() as conn:
            if not conn.execute("DELETE FROM users WHERE id = %s", [user_id]).rowcount:
                raise NotFound(t("User not found", "Ο χρήστης δεν βρέθηκε"))

    # --- datasets --------------------------------------------------------

    def _load(self, conn, user_id, dataset_id, lock=False):
        row = conn.execute(
            "SELECT * FROM datasets WHERE id = %s AND user_id = %s" + (" FOR UPDATE" if lock else ""),
            [dataset_id, user_id],
        ).fetchone()
        if row is None:
            raise NotFound(t("Dataset not found", "Το dataset δεν βρέθηκε"))
        columns = conn.execute(
            "SELECT position, name, type, has_time FROM dataset_columns "
            "WHERE dataset_id = %s ORDER BY position",
            [dataset_id],
        ).fetchall()
        return _Dataset(row, columns)

    def create_dataset(self, user_id, name, columns, rows, config=None,
                       file_type="csv", parent_id=None, cleaning=None):
        """columns: [{name, type}]. rows: iterable of tuples in column order.

        A cleaned version has parent_id and cleaning = {steps, before, after}.
        """
        if file_type not in FILE_TYPES:
            raise InvalidQuery(t(f"Unknown file type: {file_type}", f"Άγνωστος τύπος αρχείου: {file_type}"))
        columns = [
            {"position": i, "name": c["name"], "type": c["type"], "has_time": False}
            for i, c in enumerate(columns)
        ]
        if not columns or len(columns) > MAX_COLUMNS:
            raise InvalidQuery(t(f"The file must have 1 to {MAX_COLUMNS} columns", f"Το αρχείο πρέπει να έχει από 1 έως {MAX_COLUMNS} στήλες"))
        if len({c["name"] for c in columns}) != len(columns) or not all(c["name"] for c in columns):
            raise InvalidQuery(t("Column names must be unique and not empty", "Τα ονόματα των στηλών πρέπει να είναι μοναδικά και μη κενά"))
        if any(c["type"] not in SQL_TYPES for c in columns):
            raise InvalidQuery(t("Unknown column type", "Άγνωστος τύπος στήλης"))

        def clean(column, value):
            if value is None:
                return None
            if column["type"] == "number":
                return _parse_number(value)
            if column["type"] == "date":
                moment = _parse_moment(value)
                if moment.time() != time():
                    column["has_time"] = True
                return moment
            return str(value).replace("\x00", "")  # PostgreSQL text cannot hold NUL

        with self._connection() as conn:
            if conn.execute("SELECT 1 FROM users WHERE id = %s", [user_id]).fetchone() is None:
                raise NotFound(t("User not found", "Ο χρήστης δεν βρέθηκε"))
            if parent_id is not None:
                self._load(conn, user_id, parent_id, lock=True)
            draft = _Dataset({"id": 0}, columns)
            row = conn.execute(
                "INSERT INTO datasets (user_id, name, config, file_type, parent_id, cleaning) "
                "VALUES (%s, %s, %s, %s, %s, %s) RETURNING id",
                [user_id, name, Jsonb(draft.check_config(config or {})), file_type, parent_id,
                 None if cleaning is None else Jsonb(cleaning)],
            ).fetchone()
            table = sql.Identifier(f"ds_{row['id']}")
            conn.execute(sql.SQL("CREATE TABLE {} (id BIGINT PRIMARY KEY, {})").format(
                table,
                sql.SQL(", ").join(
                    sql.SQL("{} {}").format(draft.ident(c), sql.SQL(SQL_TYPES[c["type"]]))
                    for c in columns
                ),
            ))
            count = 0
            copy_sql = sql.SQL("COPY {} FROM STDIN").format(table)
            with conn.cursor() as cur, cur.copy(copy_sql) as copy:
                for values in rows:
                    if len(values) != len(columns):
                        raise InvalidQuery(t(f"Wrong number of values in row {count + 1}", f"Λάθος πλήθος τιμών στη γραμμή {count + 1}"))
                    count += 1
                    copy.write_row([count, *map(clean, columns, values)])
            with conn.cursor() as cur:
                cur.executemany(
                    "INSERT INTO dataset_columns (dataset_id, position, name, type, has_time) "
                    "VALUES (%s, %s, %s, %s, %s)",
                    [[row["id"], c["position"], c["name"], c["type"], c["has_time"]] for c in columns],
                )
            conn.execute("UPDATE datasets SET row_count = %s WHERE id = %s", [count, row["id"]])
            return self._load(conn, user_id, row["id"]).public()

    def list_datasets(self, user_id):
        """Newest first."""
        with self._connection() as conn:
            rows = conn.execute(
                "SELECT * FROM datasets WHERE user_id = %s ORDER BY id DESC", [user_id]
            ).fetchall()
            columns = conn.execute(
                "SELECT c.* FROM dataset_columns c JOIN datasets d ON d.id = c.dataset_id "
                "WHERE d.user_id = %s ORDER BY c.dataset_id, c.position",
                [user_id],
            ).fetchall()
        grouped = {}
        for column in columns:
            grouped.setdefault(column["dataset_id"], []).append(column)
        return [_Dataset(r, grouped.get(r["id"], [])).public() for r in rows]

    def get_dataset(self, user_id, dataset_id):
        with self._connection() as conn:
            return self._load(conn, user_id, dataset_id).public()

    def update_dataset(self, user_id, dataset_id, name=None, config=None):
        """config replaces the stored one as a whole."""
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id, lock=True)
            if config is not None:
                config = Jsonb(dataset.check_config(config))
            conn.execute(
                "UPDATE datasets SET name = COALESCE(%s, name), config = COALESCE(%s, config) "
                "WHERE id = %s",
                [name, config, dataset_id],
            )
            return self._load(conn, user_id, dataset_id).public()

    def delete_dataset(self, user_id, dataset_id):
        with self._connection() as conn:
            deleted = conn.execute(
                "DELETE FROM datasets WHERE id = %s AND user_id = %s", [dataset_id, user_id]
            ).rowcount
            if not deleted:
                raise NotFound(t("Dataset not found", "Το dataset δεν βρέθηκε"))

    def cleaning_history(self, user_id, dataset_id):
        """How this dataset was made, plus every cleaned version made from it. Newest first."""
        with self._connection() as conn:
            self._load(conn, user_id, dataset_id)
            rows = conn.execute(
                "WITH RECURSIVE up AS ("
                "  SELECT id, parent_id FROM datasets WHERE id = %(id)s"
                "  UNION SELECT d.id, d.parent_id FROM datasets d JOIN up ON d.id = up.parent_id"
                "), down AS ("
                "  SELECT id FROM datasets WHERE id = %(id)s"
                "  UNION SELECT d.id FROM datasets d JOIN down ON d.parent_id = down.id"
                ") SELECT id AS dataset_id, name, cleaning, created_at FROM datasets "
                "WHERE user_id = %(user)s AND cleaning IS NOT NULL "
                "AND id IN (SELECT id FROM up UNION SELECT id FROM down) ORDER BY id DESC",
                {"id": dataset_id, "user": user_id},
            ).fetchall()
        return [
            {"dataset_id": r["dataset_id"], "name": r["name"],
             **{key: r["cleaning"].get(key) for key in ("steps", "before", "after")},
             "created_at": _iso(r["created_at"])}
            for r in rows
        ]

    # --- activity and reports --------------------------------------------

    def log_activity(self, user_id, kind, dataset_id, dataset_name):
        """False when today's 'analysis' of this dataset is already logged.

        For kind 'delete' pass dataset_id=None: the dataset is gone.
        """
        if kind not in ACTIVITY_KINDS:
            raise InvalidQuery(t(f"Unknown activity: {kind}", f"Άγνωστη ενέργεια: {kind}"))
        with self._connection() as conn:
            if dataset_id is not None:
                self._load(conn, user_id, dataset_id)
            return conn.execute(
                "INSERT INTO activity (user_id, kind, dataset_id, dataset_name) "
                "VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING",
                [user_id, kind, dataset_id, dataset_name],
            ).rowcount == 1

    def overview(self, user_id, limit=10):
        """limit applies to recent_activity, newest first."""
        with self._connection() as conn:
            totals = conn.execute(
                "SELECT count(*) AS total_datasets, "
                "COALESCE(sum(row_count), 0)::bigint AS total_rows, "
                "(SELECT count(*) FROM activity WHERE user_id = %(user)s AND kind = 'analysis') "
                "AS total_analyses FROM datasets WHERE user_id = %(user)s",
                {"user": user_id},
            ).fetchone()
            recent = conn.execute(
                "SELECT id, kind, dataset_id, dataset_name, created_at FROM activity "
                "WHERE user_id = %s ORDER BY id DESC LIMIT %s",
                [user_id, limit],
            ).fetchall()
        return {**totals, "recent_activity": [_with_iso_date(r) for r in recent]}

    def create_report(self, user_id, dataset_id, title, content):
        """content is a snapshot: later changes to the dataset do not affect it."""
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            row = conn.execute(
                "INSERT INTO reports (user_id, dataset_id, dataset_name, title, content) "
                "VALUES (%s, %s, %s, %s, %s) "
                "RETURNING id, title, dataset_id, dataset_name, created_at, content",
                [user_id, dataset_id, dataset.row["name"], title, Jsonb(content)],
            ).fetchone()
        return _with_iso_date(row)

    def list_reports(self, user_id):
        """Newest first, without content."""
        with self._connection() as conn:
            rows = conn.execute(
                "SELECT id, title, dataset_id, dataset_name, created_at FROM reports "
                "WHERE user_id = %s ORDER BY id DESC",
                [user_id],
            ).fetchall()
        return [_with_iso_date(r) for r in rows]

    def get_report(self, user_id, report_id):
        with self._connection() as conn:
            row = conn.execute(
                "SELECT id, title, dataset_id, dataset_name, created_at, content FROM reports "
                "WHERE id = %s AND user_id = %s",
                [report_id, user_id],
            ).fetchone()
        if row is None:
            raise NotFound(t("Report not found", "Το report δεν βρέθηκε"))
        return _with_iso_date(row)

    def delete_report(self, user_id, report_id):
        with self._connection() as conn:
            deleted = conn.execute(
                "DELETE FROM reports WHERE id = %s AND user_id = %s", [report_id, user_id]
            ).rowcount
        if not deleted:
            raise NotFound(t("Report not found", "Το report δεν βρέθηκε"))

    # --- queries ---------------------------------------------------------

    @staticmethod
    def _period(date_from, date_to):
        start, end = _parse_day(date_from), _parse_day(date_to)
        if start and end and start > end:
            raise InvalidQuery(t("The start date is after the end date", "Η αρχική ημερομηνία είναι μετά την τελική"))
        return start, end

    def column_values(self, user_id, dataset_id, column, limit=1000):
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            ident = dataset.ident(dataset.column(column, "category"))
            rows = conn.execute(
                sql.SQL("SELECT DISTINCT {0} AS value FROM {1} WHERE {0} IS NOT NULL "
                        "ORDER BY value LIMIT %s").format(ident, dataset.table),
                [limit],
            ).fetchall()
        return {"values": [r["value"] for r in rows]}

    def get_rows(self, user_id, dataset_id, page=1, page_size=50,
                 date_from=None, date_to=None, filters=None):
        if page < 1 or page_size < 1:
            raise InvalidQuery(t("Invalid page", "Μη έγκυρη σελίδα"))
        period = self._period(date_from, date_to)
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            where, params = dataset.where(*period, filters)
            total = conn.execute(
                sql.SQL("SELECT count(*) AS n FROM {}{}").format(dataset.table, where), params
            ).fetchone()["n"]
            cur = conn.cursor(row_factory=psycopg.rows.tuple_row)
            cur.execute(
                sql.SQL("SELECT {} FROM {}{} ORDER BY id LIMIT %s OFFSET %s").format(
                    dataset.outputs(), dataset.table, where),
                [*params, page_size, (page - 1) * page_size],
            )
            names = [c["name"] for c in dataset.columns]
            return {"items": [dict(zip(names, r)) for r in cur], "total": total}

    def iter_rows(self, user_id, dataset_id, date_from=None, date_to=None, filters=None):
        """Streams tuples in column order. Bad input raises here, not while iterating."""
        period = self._period(date_from, date_to)
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
        where, params = dataset.where(*period, filters)
        query = sql.SQL("SELECT {} FROM {}{} ORDER BY id").format(
            dataset.outputs(), dataset.table, where)

        def stream():
            with self._connection() as conn:
                with conn.cursor("rows", row_factory=psycopg.rows.tuple_row) as cur:
                    cur.itersize = 2000
                    cur.execute(query, params)
                    yield from cur

        return stream()

    def compute_kpis(self, user_id, dataset_id, date_from=None, date_to=None, filters=None):
        start, end = self._period(date_from, date_to)
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            kpis = dataset.row["config"]["kpis"]
            if not kpis:
                return []
            selects = sql.SQL(", ").join(dataset.aggregate(k["agg"], k["column"]) for k in kpis)

            def values(first, last):
                where, params = dataset.where(first, last, filters)
                cur = conn.cursor(row_factory=psycopg.rows.tuple_row)
                cur.execute(sql.SQL("SELECT {} FROM {}{}").format(selects, dataset.table, where), params)
                return cur.fetchone()

            current = values(start, end)
            previous = [None] * len(kpis)
            if start and end and dataset.row["config"]["date_column"]:
                try:
                    before = (start - (end - start) - timedelta(days=1), start - timedelta(days=1))
                except OverflowError:
                    before = None
                if before:
                    previous = values(*before)
        return [
            {
                "key": f"kpi_{i}", "label": translated(kpi)["label"], "value": now, "format": kpi["format"],
                "change_pct": (now - old) / abs(old) if now is not None and old else None,
            }
            for i, (kpi, now, old) in enumerate(zip(kpis, current, previous))
        ]

    def totals(self, user_id, dataset_id, measures, date_from=None, date_to=None, filters=None):
        """One value per (agg, column) pair, over all matching rows. Column None counts rows."""
        period = self._period(date_from, date_to)
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            if not measures:
                return {"values": []}
            selects = sql.SQL(", ").join(dataset.aggregate(agg, column) for agg, column in measures)
            where, params = dataset.where(*period, filters)
            cur = conn.cursor(row_factory=psycopg.rows.tuple_row)
            cur.execute(sql.SQL("SELECT {} FROM {}{}").format(selects, dataset.table, where), params)
            return {"values": list(cur.fetchone())}

    def chart_data(self, user_id, dataset_id, x, y=None, agg="sum", interval=None,
                   group_by=None, date_from=None, date_to=None, filters=None):
        """Labels exist only for periods/categories that have rows."""
        period = self._period(date_from, date_to)
        interval = interval or "day"
        empty = t("(empty)", "(κενό)")
        if interval not in INTERVALS:
            raise InvalidQuery(t(f"Unknown interval: {interval}", f"Άγνωστο διάστημα: {interval}"))
        with self._connection() as conn:
            dataset = self._load(conn, user_id, dataset_id)
            column = dataset.column(x, "date", "category")
            value = dataset.aggregate(agg, y)
            where, params = dataset.where(*period, filters)
            if column["type"] == "date":
                label = sql.SQL("to_char({}, {})").format(
                    dataset.ident(column), sql.Literal(INTERVALS[interval]))
            else:
                label = sql.SQL("COALESCE({}, {})").format(
                    dataset.ident(column), sql.Literal(empty))
            if group_by:
                group = sql.SQL("COALESCE({}, {})").format(
                    dataset.ident(dataset.column(group_by, "category")), sql.Literal(empty))
            else:
                group = sql.SQL("''::text")
            rows = conn.execute(
                sql.SQL("SELECT {} AS label, {} AS grp, {} AS value FROM {}{} "
                        "GROUP BY 1, 2 ORDER BY 1, 2").format(label, group, value, dataset.table, where),
                params,
            ).fetchall()
        rows = [r for r in rows if r["label"] is not None]  # rows without a date
        labels = list(dict.fromkeys(r["label"] for r in rows))
        index = {label: i for i, label in enumerate(labels)}
        series = {} if group_by else {"": [None] * len(labels)}
        for r in rows:
            series.setdefault(r["grp"], [None] * len(labels))[index[r["label"]]] = r["value"]
        name = y or t("Count", "Πλήθος")
        return {
            "labels": labels,
            "series": [{"name": k if group_by else name, "values": series[k]} for k in sorted(series)],
        }
