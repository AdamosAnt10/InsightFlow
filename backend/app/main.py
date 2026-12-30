"""InsightFlow API. Start with: python -m uvicorn app.main:create_app --factory"""
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from psycopg import OperationalError
from pydantic import AfterValidator, BaseModel, Field
from starlette.datastructures import Headers
from starlette.exceptions import HTTPException as StarletteHTTPException

from insightflow_db import Conflict, Database, InvalidQuery, NotFound, demo
from insightflow_db.language import set_language, t

from . import cleaning, ingest, ml, report, security, stats
from .ai import Assistant, build_context, create_assistant
from .config import load_settings
from .convert import frame_from_rows, rows_from_frame
from .errors import AIError, BadData
from .estimate import Estimator, ModelCache
from .limits import HOUR, Limits, client_ip, heavy

log = logging.getLogger("insightflow")
MB = 1024 * 1024
MEDIA_TYPES = {"csv": "text/csv; charset=utf-8",
               "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}


# --- request bodies ------------------------------------------------------

def _not_blank(value):
    value = value.replace("\x00", "").strip()
    if not value:
        raise ValueError("blank")
    return value


Name = Annotated[str, Field(max_length=200), AfterValidator(_not_blank)]
Email = Annotated[str, Field(max_length=254, pattern=r"^\s*[^@\s\x00]+@[^@\s\x00]+\.[^@\s\x00]+\s*$")]
Password = Annotated[str, Field(min_length=8, max_length=200)]


class Register(BaseModel):
    name: Name
    email: Email
    password: Password


class Login(BaseModel):
    email: Annotated[str, Field(max_length=254)]
    password: Annotated[str, Field(max_length=200)]


class Profile(BaseModel):
    name: Name


class PasswordChange(BaseModel):
    current_password: Annotated[str, Field(max_length=200)]
    new_password: Password


class Kpi(BaseModel):
    column: str | None = None
    agg: Literal["sum", "avg", "count"]
    label: Annotated[str, Field(max_length=200)] = ""
    format: Literal["number", "currency", "percent"] = "number"


class Config(BaseModel):
    date_column: str | None = None
    kpis: Annotated[list[Kpi], Field(max_length=20)] = []


class DatasetUpdate(BaseModel):
    name: Name | None = None
    config: Config | None = None


class CleanRequest(BaseModel):
    name: Name | None = None
    steps: Annotated[list[cleaning.Step], Field(min_length=1, max_length=50)]


class Filter(BaseModel):
    column: str
    value: str


class Scope(BaseModel):
    date_from: str | None = Field(None, alias="from")
    date_to: str | None = Field(None, alias="to")
    filters: list[Filter] = []

    def options(self):
        return {"date_from": self.date_from, "date_to": self.date_to,
                "filters": [(f.column, f.value) for f in self.filters]}


class NewReport(Scope):
    title: Name
    insights: bool = False


class EstimateModel(Scope):
    target: str
    columns: Annotated[list[str], Field(min_length=1, max_length=100)] | None = None


class EstimateValues(EstimateModel):
    values: Annotated[dict[str, float | str | None], Field(max_length=100)]


class Question(Scope):
    question: Annotated[str, Field(max_length=1000), AfterValidator(_not_blank)]


# --- dependencies --------------------------------------------------------

def database(request: Request):
    return request.app.state.db


def current_user(request: Request,
                 token: Annotated[HTTPAuthorizationCredentials | None, Depends(HTTPBearer(auto_error=False))]):
    user_id = security.read_token(token.credentials, request.app.state.settings.jwt_secret) if token else None
    user = request.app.state.db.get_user(user_id) if user_id is not None else None
    if user is None:
        raise HTTPException(401, t("You need to sign in", "Χρειάζεται σύνδεση"), {"WWW-Authenticate": "Bearer"})
    return user


class OwnDataset:
    """A dataset of the current user. Someone else's gives 404 like a missing one."""

    def __init__(self, dataset_id: int, db: Annotated[Database, Depends(database)],
                 user: Annotated[dict, Depends(current_user)]):
        self.db, self.user_id, self.id = db, user["id"], dataset_id
        self.info = db.get_dataset(self.user_id, dataset_id)
        self.columns = self.info["columns"]

    def frame(self, **scope):
        return frame_from_rows(self.db.iter_rows(self.user_id, self.id, **scope), self.columns)


Db = Annotated[Database, Depends(database)]
User = Annotated[dict, Depends(current_user)]
Dataset = Annotated[OwnDataset, Depends()]


def scope_from_query(
    dataset: Dataset,
    date_from: Annotated[str | None, Query(alias="from")] = None,
    date_to: Annotated[str | None, Query(alias="to")] = None,
    filter: Annotated[list[str], Query()] = [],
):
    """from, to and repeated filter=column:value. Column names may contain ':'."""
    names = sorted((c["name"] for c in dataset.columns), key=len, reverse=True)
    filters = []
    for item in filter:
        name = next((n for n in names if item.startswith(n + ":")), None)
        if name is None:
            raise BadData(t(f"Invalid filter: {item}", f"Μη έγκυρο φίλτρο: {item}"))
        filters.append((name, item[len(name) + 1:]))
    return {"date_from": date_from, "date_to": date_to, "filters": filters}


ScopeQuery = Annotated[dict, Depends(scope_from_query)]
Heavy = Depends(heavy, scope="function")  # free again before the reply is sent
api = APIRouter(prefix="/api")


@api.get("/config")
def public_config(request: Request):
    settings = request.app.state.settings
    return {"demo": settings.public_demo, "max_upload_mb": settings.max_upload_mb}


def _too_large(max_mb):
    return t(f"The file is larger than {max_mb} MB", f"Το αρχείο ξεπερνά τα {max_mb} MB")


# --- account -------------------------------------------------------------

def _session(request, user):
    token = security.create_token(user["id"], request.app.state.settings.jwt_secret)
    return {"access_token": token, "expires_in": int(security.TOKEN_LIFETIME.total_seconds()), "user": {k: user[k] for k in ("id", "name", "email")}}


@api.post("/auth/register", status_code=201, dependencies=[Heavy])
def register(body: Register, request: Request, db: Db):
    request.app.state.limits.hit(("register", client_ip(request), 5, HOUR), ("register", "all", 60, 24 * HOUR))
    user = db.create_user(body.name, body.email.strip(), security.hash_password(body.password))
    return _session(request, user)


@api.post("/auth/login", dependencies=[Heavy])
def login(body: Login, request: Request, db: Db):
    request.app.state.limits.hit(("login", client_ip(request), 30, HOUR / 4),
                                 ("login", body.email.strip().lower(), 20, HOUR / 4))
    user = db.get_user_by_email(body.email.replace("\x00", ""))
    if not security.verify_password(body.password, user and user["password_hash"]):
        raise HTTPException(401, t("Wrong email or password", "Λάθος email ή κωδικός"))
    return _session(request, user)


@api.get("/auth/me")
def me(user: User):
    return user


@api.patch("/auth/me")
def update_me(body: Profile, user: User, db: Db):
    return db.update_user(user["id"], name=body.name)


@api.post("/auth/password", status_code=204, dependencies=[Heavy])
def change_password(body: PasswordChange, request: Request, user: User, db: Db):
    request.app.state.limits.hit(("password", user["id"], 10, HOUR))
    stored = db.get_user_by_email(user["email"])
    if not security.verify_password(body.current_password, stored and stored["password_hash"]):
        raise BadData(t("The current password is not correct", "Ο τρέχων κωδικός δεν είναι σωστός"))
    db.update_user(user["id"], password_hash=security.hash_password(body.new_password))


@api.get("/overview")
def overview(user: User, db: Db):
    return db.overview(user["id"])


# --- datasets ------------------------------------------------------------

@api.get("/datasets")
def list_datasets(user: User, db: Db):
    return db.list_datasets(user["id"])


@api.post("/datasets", status_code=201, dependencies=[Heavy])
def upload_dataset(file: UploadFile, request: Request, user: User, db: Db):
    limits, max_mb = request.app.state.limits, request.app.state.settings.max_upload_mb
    limits.hit(("write", user["id"], 60, HOUR))
    limits.room(db, user["id"])
    filename = Path((file.filename or "").replace("\\", "/")).name.replace("\x00", "")
    stem, _, extension = filename.rpartition(".")
    if extension.lower() not in ("csv", "xlsx"):
        raise HTTPException(415, t("Only CSV and XLSX files are supported", "Υποστηρίζονται μόνο αρχεία CSV και XLSX"))
    content = file.file.read(max_mb * MB + 1)
    if len(content) > max_mb * MB:
        raise HTTPException(413, _too_large(max_mb))
    file_type, columns, frame, percent = ingest.read_file(filename, content)
    dataset = db.create_dataset(
        user["id"], stem.strip()[:200] or t("Untitled", "Χωρίς όνομα"), columns, rows_from_frame(frame, columns),
        ingest.suggest_config(columns, frame, percent), file_type=file_type)
    db.log_activity(user["id"], "upload", dataset["id"], dataset["name"])
    return dataset


@api.post("/datasets/demo", status_code=201, dependencies=[Heavy])
def add_demo_dataset(request: Request, user: User, db: Db, kind: Literal["sales", "staff", "stock"] = "sales"):
    """Made-up data, for visitors without a file of their own."""
    request.app.state.limits.hit(("write", user["id"], 60, HOUR))
    request.app.state.limits.room(db, user["id"])
    dataset = demo.seed(db, user["id"], kind)
    db.log_activity(user["id"], "upload", dataset["id"], dataset["name"])
    return dataset


@api.get("/datasets/{dataset_id}")
def get_dataset(dataset: Dataset):
    return dataset.info


@api.patch("/datasets/{dataset_id}")
def update_dataset(body: DatasetUpdate, dataset: Dataset):
    config = body.config.model_dump() if body.config else None
    return dataset.db.update_dataset(dataset.user_id, dataset.id, name=body.name, config=config)


@api.delete("/datasets/{dataset_id}", status_code=204)
def delete_dataset(dataset: Dataset):
    dataset.db.delete_dataset(dataset.user_id, dataset.id)
    dataset.db.log_activity(dataset.user_id, "delete", None, dataset.info["name"])


@api.get("/datasets/{dataset_id}/rows")
def rows(dataset: Dataset, scope: ScopeQuery, page: Annotated[int, Query(ge=1, le=10**9)] = 1,
         page_size: Annotated[int, Query(ge=1, le=500)] = 50):
    return dataset.db.get_rows(dataset.user_id, dataset.id, page=page, page_size=page_size, **scope)


@api.get("/datasets/{dataset_id}/columns/{name:path}/values")
def column_values(dataset: Dataset, name: str):
    return dataset.db.column_values(dataset.user_id, dataset.id, name)


@api.get("/datasets/{dataset_id}/summary", dependencies=[Heavy])
def summary(dataset: Dataset):
    result = stats.summary(dataset.frame(), dataset.columns)
    dataset.db.log_activity(dataset.user_id, "analysis", dataset.id, dataset.info["name"])
    return result


@api.get("/datasets/{dataset_id}/correlations", dependencies=[Heavy])
def correlations(dataset: Dataset, scope: ScopeQuery):
    return stats.correlations(dataset.frame(**scope), dataset.columns)


@api.get("/datasets/{dataset_id}/kpis")
def kpis(dataset: Dataset, scope: ScopeQuery):
    return dataset.db.compute_kpis(dataset.user_id, dataset.id, **scope)


@api.get("/datasets/{dataset_id}/totals")
def totals(dataset: Dataset, scope: ScopeQuery,
           measure: Annotated[list[str], Query(min_length=1, max_length=40)]):
    """Repeated measure=agg:column. Without a column (count:) all rows are counted."""
    pairs = [(agg, column or None) for agg, _, column in (m.partition(":") for m in measure)]
    return dataset.db.totals(dataset.user_id, dataset.id, pairs, **scope)


@api.get("/datasets/{dataset_id}/chart")
def chart(dataset: Dataset, scope: ScopeQuery, x: str, y: str | None = None,
          agg: Literal["sum", "avg", "count"] = "sum", interval: Literal["day", "month"] = "day",
          group_by: str | None = None):
    return dataset.db.chart_data(dataset.user_id, dataset.id, x, y=y, agg=agg, interval=interval,
                                 group_by=group_by, **scope)


@api.get("/datasets/{dataset_id}/scatter", dependencies=[Heavy])
def scatter(dataset: Dataset, scope: ScopeQuery, x: str, y: str,
            limit: Annotated[int, Query(ge=1, le=10_000)] = 1000):
    return stats.scatter(dataset.frame(**scope), dataset.columns, x, y, limit)


@api.get("/datasets/{dataset_id}/histogram", dependencies=[Heavy])
def histogram(dataset: Dataset, scope: ScopeQuery, column: str,
              bins: Annotated[int, Query(ge=1, le=200)] = 20):
    return stats.histogram(dataset.frame(**scope), dataset.columns, column, bins)


@api.get("/datasets/{dataset_id}/export", dependencies=[Heavy])
def export(dataset: Dataset, scope: ScopeQuery, format: Literal["csv", "xlsx"] = "csv"):
    data = dataset.db.iter_rows(dataset.user_id, dataset.id, **scope)
    filename = quote(f"{dataset.info['name']}.{format}", safe="")
    headers = {"Content-Disposition": f"attachment; filename=\"export.{format}\"; filename*=UTF-8''{filename}"}
    if format == "xlsx":
        return Response(ingest.write_xlsx(dataset.columns, data), media_type=MEDIA_TYPES[format], headers=headers)
    names = [c["name"] for c in dataset.columns]
    return StreamingResponse(ingest.write_csv(names, data), media_type=MEDIA_TYPES[format], headers=headers)


# --- cleaning ------------------------------------------------------------

@api.post("/datasets/{dataset_id}/clean", status_code=201, dependencies=[Heavy])
def clean_dataset(body: CleanRequest, request: Request, dataset: Dataset):
    request.app.state.limits.hit(("write", dataset.user_id, 60, HOUR))
    request.app.state.limits.room(dataset.db, dataset.user_id)
    frame = dataset.frame()
    before = stats.shape(frame)
    cleaned, columns, config = cleaning.clean(frame, dataset.columns, dataset.info["config"], body.steps)
    after = stats.shape(cleaned)
    steps = [step.model_dump(exclude_none=True) for step in body.steps]
    result = dataset.db.create_dataset(
        dataset.user_id, body.name or f"{dataset.info['name'][:180]} {t('(cleaned)', '(καθαρισμένο)')}", columns,
        rows_from_frame(cleaned, columns), config, file_type=dataset.info["file_type"],
        parent_id=dataset.id, cleaning={"steps": steps, "before": before, "after": after})
    dataset.db.log_activity(dataset.user_id, "clean", result["id"], result["name"])
    return {"dataset": result, "before": before, "after": after}


@api.get("/datasets/{dataset_id}/cleaning-history")
def cleaning_history(dataset: Dataset):
    return dataset.db.cleaning_history(dataset.user_id, dataset.id)


# --- machine learning ----------------------------------------------------

@api.get("/datasets/{dataset_id}/ml/forecast", dependencies=[Heavy])
def ml_forecast(dataset: Dataset, scope: ScopeQuery, y: str | None = None,
                agg: Literal["sum", "avg", "count"] = "sum", interval: Literal["day", "month"] = "month",
                periods: int | None = None):
    date_column = dataset.info["config"]["date_column"]
    if not date_column:
        raise BadData(t("A forecast needs a date column in the settings of the dataset", "Η πρόβλεψη χρειάζεται στήλη ημερομηνίας στις ρυθμίσεις του dataset"))
    data = dataset.db.chart_data(dataset.user_id, dataset.id, date_column, y=y, agg=agg,
                                 interval=interval, **scope)
    first = last = None
    if interval == "month" and data["labels"]:  # to spot half-finished months
        days = dataset.db.chart_data(dataset.user_id, dataset.id, date_column, agg="count",
                                     interval="day", **scope)["labels"]
        if len(days) > len(data["labels"]):  # one date per month means monthly figures, all complete
            first, last = days[0], days[-1]
    return ml.forecast(data, interval, agg, periods, first, last)


@api.get("/datasets/{dataset_id}/ml/anomalies", dependencies=[Heavy])
def ml_anomalies(dataset: Dataset, scope: ScopeQuery, column: str,
                 limit: Annotated[int, Query(ge=1, le=500)] = 50):
    return ml.anomalies(dataset.frame(**scope), dataset.columns, column, limit)


@api.get("/datasets/{dataset_id}/ml/segments", dependencies=[Heavy])
def ml_segments(dataset: Dataset, scope: ScopeQuery,
                columns: Annotated[list[str], Query(min_length=1, max_length=20)],
                k: Annotated[int | None, Query(ge=2, le=10)] = None):
    return ml.segments(dataset.frame(**scope), dataset.columns, columns, k)


def _estimator(dataset, body, request):
    scope = body.options()
    # The period filter depends on which column is the date column.
    key = repr((dataset.id, dataset.info["config"]["date_column"], body.target, body.columns, scope))
    return request.app.state.models.get(
        key, lambda: Estimator(dataset.frame(**scope), dataset.columns, body.target, body.columns))


@api.post("/datasets/{dataset_id}/ml/estimate/model", dependencies=[Heavy])
def ml_estimate_model(body: EstimateModel, request: Request, dataset: Dataset):
    return _estimator(dataset, body, request).describe()


@api.post("/datasets/{dataset_id}/ml/estimate", dependencies=[Heavy])
def ml_estimate(body: EstimateValues, request: Request, dataset: Dataset):
    return _estimator(dataset, body, request).estimate(body.values)


# --- AI ------------------------------------------------------------------

def _ai_context(dataset, body):
    scope = body.options()
    frame = dataset.frame(**scope)
    if frame.empty:
        raise BadData(t("There is no data for these filters", "Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα"))
    kpis = dataset.db.compute_kpis(dataset.user_id, dataset.id, **scope)
    return build_context(dataset.info["name"], frame, dataset.columns,
                         dataset.info["config"]["date_column"], kpis)


def assistant(request: Request, user: User):
    if not request.app.state.ai.enabled:
        raise AIError(503, t("AI is not set up: the key is missing from .env", "Το AI δεν έχει ρυθμιστεί: λείπει το κλειδί στο .env"))
    return request.app.state.ai


Ai = Annotated[Assistant, Depends(assistant)]


@api.get("/ai/status")
def ai_status(request: Request, user: User):
    return {"enabled": request.app.state.ai.enabled}


@api.post("/datasets/{dataset_id}/ai/insights")
def ai_insights(body: Scope, dataset: Dataset, ai: Ai):
    return ai.insights(_ai_context(dataset, body))


@api.post("/datasets/{dataset_id}/ai/ask")
def ai_ask(body: Question, dataset: Dataset, ai: Ai):
    return ai.ask(_ai_context(dataset, body), body.question)


# --- reports -------------------------------------------------------------

@api.post("/datasets/{dataset_id}/reports", status_code=201, dependencies=[Heavy])
def create_report(body: NewReport, dataset: Dataset, request: Request, user: User):
    request.app.state.limits.hit(("write", dataset.user_id, 60, HOUR))
    request.app.state.limits.report_room(dataset.db, dataset.user_id)
    content = report.snapshot(dataset, body.options())
    if body.insights:
        content["insights"] = assistant(request, user).insights(_ai_context(dataset, body))
    created = dataset.db.create_report(dataset.user_id, dataset.id, body.title, content)
    dataset.db.log_activity(dataset.user_id, "report", dataset.id, dataset.info["name"])
    return created


@api.get("/reports")
def list_reports(user: User, db: Db):
    return db.list_reports(user["id"])


@api.get("/reports/{report_id}")
def get_report(report_id: int, user: User, db: Db):
    return db.get_report(user["id"], report_id)


@api.get("/reports/{report_id}/pdf", dependencies=[Heavy])
def report_pdf(report_id: int, user: User, db: Db):
    saved = db.get_report(user["id"], report_id)
    filename = quote(f"{saved['title']}.pdf", safe="")
    return Response(report.to_pdf(saved), media_type="application/pdf", headers={
        "Content-Disposition": f"attachment; filename=\"report.pdf\"; filename*=UTF-8''{filename}"})


@api.delete("/reports/{report_id}", status_code=204)
def delete_report(report_id: int, user: User, db: Db):
    db.delete_report(user["id"], report_id)


@api.api_route("/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def unknown_endpoint(path: str):
    raise HTTPException(404, t("There is no such endpoint", "Δεν υπάρχει αυτό το endpoint"))


# --- application ---------------------------------------------------------

class Frontend(StaticFiles):
    """Serves index.html for the addresses that React Router handles."""

    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as error:
            if error.status_code != 404 or Path(path).suffix:
                raise
            return await super().get_response("index.html", scope)


class RequestLanguage:
    """Sets the language of each request from Accept-Language.

    Plain ASGI: threads and tasks started by the request copy the value, and nothing outlives the request.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            set_language(Headers(scope=scope).get("accept-language"))
        await self.app(scope, receive, send)


def _validation_message(error: RequestValidationError):
    first = error.errors()[0]
    field = ".".join(str(p) for p in first["loc"] if p not in ("body", "query", "path"))
    messages = {
        "missing": t("is missing", "λείπει"),
        "string_too_short": t("is too short", "είναι πολύ μικρό"),
        "string_too_long": t("is too long", "είναι πολύ μεγάλο"),
        "string_pattern_mismatch": t("does not have the right format", "δεν έχει σωστή μορφή"),
        "json_invalid": t("is not valid JSON", "δεν είναι έγκυρο JSON"),
    }
    if field == "password" or field == "new_password":
        messages["string_too_short"] = t("needs at least 8 characters", "χρειάζεται τουλάχιστον 8 χαρακτήρες")
    problem = messages.get(first["type"]) or t("does not have a valid value", "δεν έχει έγκυρη τιμή")
    return f"{t('Invalid request', 'Μη έγκυρο αίτημα')}: {field or t('body', 'σώμα')} {problem}"


def _responder(status, message=None):
    """message: a function, because the language is only known during a request."""
    def handler(request, error):
        if status >= 500:
            log.error("%s: %s", type(error).__name__, error)
        return JSONResponse({"detail": message() if message else str(error)}, status)
    return handler


def create_app(settings=None, ai=None):
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app):
        app.state.db = Database(settings.dsn)
        try:
            app.state.db.migrate()
            yield
        finally:
            app.state.db.close()

    app = FastAPI(title="InsightFlow API", lifespan=lifespan)
    app.state.settings = settings
    app.state.ai = ai or create_assistant(settings)
    app.state.models = ModelCache()
    app.state.limits = Limits(settings.public_demo)

    @app.middleware("http")
    async def refuse_large_bodies(request, call_next):
        """Stops before the body is stored on disk."""
        length = request.headers.get("content-length", "0")
        if length.isdigit() and int(length) > (settings.max_upload_mb + 1) * MB:
            return JSONResponse({"detail": _too_large(settings.max_upload_mb)}, 413)
        return await call_next(request)

    app.add_middleware(RequestLanguage)  # added last, so it runs before everything else

    app.add_exception_handler(NotFound, _responder(404))
    app.add_exception_handler(Conflict, _responder(409))
    app.add_exception_handler(InvalidQuery, _responder(422))
    app.add_exception_handler(BadData, _responder(422))
    app.add_exception_handler(OperationalError, _responder(503, lambda: t("The database is not responding", "Η βάση δεδομένων δεν απαντά")))
    app.add_exception_handler(AIError, lambda request, error: JSONResponse({"detail": str(error)}, error.status))
    app.add_exception_handler(RequestValidationError,
                              lambda request, error: JSONResponse({"detail": _validation_message(error)}, 422))
    app.include_router(api)
    if settings.frontend_dir:
        app.mount("/", Frontend(directory=settings.frontend_dir, html=True))
    return app
