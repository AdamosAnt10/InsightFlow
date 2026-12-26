# InsightFlow – Business Intelligence Platform

**[Demo online](https://insightflow-16vq.onrender.com)** · [English](README.md)

Το demo είναι σε δωρεάν υπηρεσία: αν δεν έχει μπει κανείς για λίγο, το πρώτο άνοιγμα αργεί περίπου ένα λεπτό.
Το AI είναι κλειστό εκεί.

Ανεβάζεις CSV ή Excel και παίρνεις στατιστικά, καθαρισμό δεδομένων, KPI, γραφήματα, προβλέψεις και
προαιρετικά AI. Η εφαρμογή ανοίγει στα αγγλικά και γυρίζει στα ελληνικά με το κουμπί ΕΛ, πάνω δεξιά.

| Μέρος | Τεχνολογίες | Φάκελος |
|---|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, Recharts | `frontend/` |
| Backend | Python, FastAPI, Pandas, NumPy, Scikit-learn, Claude ή Gemini API | `backend/app/` |
| Βάση | PostgreSQL, SQL με psycopg | `backend/insightflow_db/`, `database/setup.sql` |

## Με Docker (ο πιο εύκολος τρόπος)

Χρειάζεται μόνο το [Docker Desktop](https://www.docker.com/products/docker-desktop/), ανοιχτό. Μέσα από τον φάκελο
του project:

```powershell
docker compose up --build -d
```

Άνοιξε το http://localhost:8000 και φτιάξε λογαριασμό. Η πρώτη φορά αργεί μερικά λεπτά.

| Ενέργεια | Εντολή |
|---|---|
| Σταμάτημα (τα δεδομένα μένουν) | `docker compose down` |
| Μηνύματα της εφαρμογής | `docker compose logs app` |
| Διαγραφή **και όλων των δεδομένων** | `docker compose down -v` |

Για τον AI βοηθό ή για άλλη θύρα, αντέγραψε το `.env.example` σε `.env`, συμπλήρωσέ το και ξανατρέξε την πρώτη
εντολή. Το Docker έχει δική του βάση, ξεχωριστή από την εγκατάσταση χωρίς Docker.

## Εκκίνηση χωρίς Docker

Διπλό κλικ στο `start.bat` και μετά άνοιξε το http://localhost:8000.
Η εφαρμογή δουλεύει όσο μένει ανοιχτό το παράθυρο. Με Ctrl+C σταματά. Τα δεδομένα μένουν στη βάση.

Τεκμηρίωση API: http://localhost:8000/docs

## Πρώτη εγκατάσταση χωρίς Docker

Χρειάζονται Python 3.11+, Node.js και PostgreSQL. Κάθε εντολή τρέχει από τον φάκελο `InsightFlow`.

1. Δημιουργία της βάσης, μία φορά. Ζητά τον κωδικό του `postgres` και μετά έναν νέο κωδικό για την εφαρμογή:

   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d template1 -f database\setup.sql
   ```

2. Πακέτα του backend:

   ```powershell
   python -m venv backend\.venv; backend\.venv\Scripts\python -m pip install -r backend\requirements-dev.txt
   ```

3. Ρυθμίσεις. Μετά άνοιξε το `backend\.env` και γράψε τον νέο κωδικό στο `DATABASE_PASSWORD`:

   ```powershell
   backend\.venv\Scripts\python backend\create_env.py
   ```

4. Build του frontend:

   ```powershell
   npm --prefix frontend ci; npm --prefix frontend run build
   ```

Το `backend\.env` έχει κωδικούς: μην το στείλεις πουθενά και μην το βάλεις στο Git.

## Ανάπτυξη

- Μετά από αλλαγή στο frontend: `npm --prefix frontend run build`. Για άμεση ανανέωση ενώ γράφεις,
  άφησε ανοιχτό το `start.bat` και τρέξε `npm --prefix frontend run dev`.
- Tests (σε προσωρινή PostgreSQL, δεν αγγίζουν τα δεδομένα σου), μέσα από το `backend`:
  `.venv\Scripts\python -m pytest`

Προδιαγραφές και API: [SPEC.md](SPEC.md). Λεπτομέρειες: [backend](backend/README.md), [frontend](frontend/README.md).

## Ανέβασμα online

[Οδηγίες για Render και Neon](docs/deploy.el.md).
