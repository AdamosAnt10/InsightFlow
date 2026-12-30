# InsightFlow backend

FastAPI, Pandas/NumPy, scikit-learn and the Claude or Gemini API. All SQL is in the `insightflow_db` package.

## Setup (once, Python 3.11+)

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r requirements.txt
```

```powershell
.venv\Scripts\python create_env.py
```

Then open `.env` and fill in:

| Setting | What it is |
|---|---|
| `DATABASE_PASSWORD` | The password of the `insightflow` role in PostgreSQL, inside the single quotes |
| `ANTHROPIC_API_KEY` | Optional: a Claude API key. Without any key the AI stays off |
| `GEMINI_API_KEY` | Optional: a Gemini API key. Used when there is no `ANTHROPIC_API_KEY` |
| `INSIGHTFLOW_DB_PATH` | The folder that **contains** `insightflow_db`, if it is not next to `app` |
| `FRONTEND_DIR` | The `dist` folder of the frontend. Empty = only the API |

`.env` contains passwords: do not send it anywhere and do not add it to Git.

## Start

```powershell
.venv\Scripts\python -m uvicorn app.main:create_app --factory --port 8000
```

App: http://localhost:8000. API documentation: http://localhost:8000/docs.
The database tables are created automatically.

## Tests

They start a temporary PostgreSQL, do not touch your database and do not call any AI API.
They need `INSIGHTFLOW_DB_PATH` (or the package next to `app`).

```powershell
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

```powershell
.venv\Scripts\python -m pytest
```

## Languages

English is the default. A request with `Accept-Language: el` gets Greek messages, demo data, file names and reports.
Every text is written as `t("English", "Ελληνικά")`, inside a function: the language is only known during a request.

- KPI names that the app made up itself follow the request. Names the user wrote never change.
- A report keeps the language it was created in, also in its PDF. Reports without a stored language are Greek.
- The AI answers in the language of the question, and writes summaries in the language of the request.
- Startup and log messages are only in English.

## AI and data

Only aggregates are sent to the Claude or Gemini API: column names, statistics, KPIs, totals per category and per
month. Rows are not sent, and neither are values of text columns with more than 50 different values (such as names or
emails). The model is set in `AI_MODEL` or `GEMINI_MODEL`. In the free tier of Gemini, Google may use what is sent to
improve its products, so do not upload sensitive data.

## Files

| File | Role |
|---|---|
| `app/main.py` | Endpoints, request checks, language of the request, errors |
| `app/security.py` | Passwords (Argon2) and tokens (JWT, 30 minutes) |
| `app/ingest.py`, `app/convert.py` | Reading and exporting CSV/XLSX, detecting types |
| `app/stats.py`, `app/cleaning.py` | Statistics and cleaning |
| `app/ml.py` | Forecast, anomalies, segments |
| `app/estimate.py` | Estimates one column from the others, without dates |
| `app/limits.py` | Limits for a public demo. They only apply with `PUBLIC_DEMO=1` |
| `app/report.py`, `app/fonts/` | Report snapshot and PDF (DejaVu Sans font, for Greek) |
| `app/ai.py` | Claude and Gemini API |
| `insightflow_db/language.py`, `insightflow_db/labels.py` | Language of the request, automatic KPI names |
