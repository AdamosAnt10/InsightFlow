# InsightFlow – Business Intelligence Platform

A full-stack web app that turns a CSV or Excel file into statistics, KPIs, interactive charts, forecasts and
AI-written insights.

**[Live demo](https://insightflow-16vq.onrender.com)** · [Ελληνικά](README.el.md)

The demo runs on free hosting: after a quiet period the first page takes about a minute to load. You can sign up with a
made-up email and load ready-made sales, staff or stock data with one click. The AI assistant is off there.

![Home page with key figures, revenue with its forecast, revenue by city, recent datasets and the AI card](docs/images/overview.png)

The interface is in English, with Greek one click away. The screenshots use generated demo data.

## Features

- **Upload** CSV and Excel files up to 20 MB. Column types, delimiters, Greek encodings and number formats are detected
  automatically.
- **Home page that adapts to the file**: suggested cards and charts you can change, comparison with the previous month and
  a forecast when there are dates, comparisons by category when there are not.
- **Data Explorer** with statistics per column, missing values, duplicate rows and a preview.
- **Data cleaning** in steps: remove duplicates, fill or drop missing values, rename, change type, filter. Every run
  creates a new version with its history, and the original stays untouched.
- **Analytics** with configurable KPIs, filters, line, bar, pie, scatter and histogram charts, and correlations.
- **Compare** two datasets: key figures, months and categories side by side, over the full months both files have. Columns
  with different names can be matched by hand.
- **Machine learning**: forecasts with an error range, estimates of one column from the others with a tested
  error, unusual values and segments.
- **AI assistant** that writes a summary and answers questions about the data, with Claude or Gemini.
- **Reports** that keep the KPIs, charts and an optional AI summary as they were, with PDF download.
- **Export** to CSV and Excel.
- **English and Greek** interface, error messages, sample data and PDF reports.
- **Accounts**, where each user only sees their own data. Responsive layout and dark theme.

| Analytics | Forecasts |
|---|---|
| ![Filters, KPIs and charts](docs/images/analytics.png) | ![Monthly revenue forecast with its range](docs/images/ml.png) |
| **Data Explorer** | **AI assistant** |
| ![Statistics per column and a preview of the rows](docs/images/explorer.png) | ![A question about profit, answered by the AI](docs/images/ai.png) |

**Compare**: two files side by side, with the change from the first to the second.

![Sales of two years compared by key figures and by month](docs/images/compare.png)

**Value estimate**: learns one column from the others and shows its error on rows it has not seen.

![Revenue estimated from product, city and quantity, with the tested error](docs/images/estimate.png)

<img src="docs/images/mobile.png" width="260" alt="The dashboard on a phone">

## Tech stack

| Part | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, Recharts |
| Backend | Python, FastAPI, Pandas, NumPy, scikit-learn |
| Database | PostgreSQL, plain SQL with psycopg |
| AI | Claude API or Gemini API |
| Tooling | Docker, pytest |

```mermaid
flowchart LR
  Browser["React app"] -->|"REST, JWT"| API["FastAPI"]
  API --> ML["Pandas, scikit-learn"]
  API -->|SQL| DB[("PostgreSQL")]
  API -->|"aggregates only"| AI["Claude or Gemini"]
```

## Run it with Docker

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/). From the project folder:

```bash
docker compose up --build -d
```

Open http://localhost:8000 and create an account. The first build takes a few minutes.

- Stop it with `docker compose down`. The data stays. `docker compose down -v` also deletes all data.
- For the AI assistant or a different port, copy `.env.example` to `.env`, fill it in and run the first command again.
  Without a key, everything except the AI works.

API documentation: http://localhost:8000/docs

`render.yaml` deploys a public demo on the free plans of Render and Neon. In that mode the app limits sign-ups, logins,
file size and storage, runs heavy work one request at a time to fit in 512 MB, and keeps the AI off.
See the [Greek guide](docs/deploy.el.md).

To run it without Docker, see the [Greek guide](README.el.md).

## Design decisions

- **The AI never receives rows.** It gets totals, statistics and column names. Values of text columns with more than
  50 distinct values, such as names or emails, are left out.
- **Each dataset is a typed PostgreSQL table**, so filters and aggregations run in the database.
- **Honest forecasts.** Half-finished months are left out of training, and the reported error comes from recent periods
  that the model did not see.
- **Security.** Passwords are hashed with Argon2, SQL values are always parameters, another user's dataset answers 404
  like a missing one, and CSV exports are protected against formula injection.

## Tests

163 backend tests run against a temporary PostgreSQL and never call an AI service. From the `backend` folder, after the
[setup without Docker](README.el.md):

```powershell
.venv\Scripts\python -m pytest
```

## Project structure

```
frontend/                 React app
backend/app/              FastAPI: endpoints, file import, cleaning, ML, AI
backend/insightflow_db/   All SQL and the migrations
backend/tests/            Tests
database/                 Setup without Docker
Dockerfile, compose.yaml  Docker
```
