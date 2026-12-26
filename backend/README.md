# InsightFlow backend

FastAPI, Pandas/NumPy, scikit-learn και Claude ή Gemini API. Όλη η SQL είναι στο πακέτο `insightflow_db`.

## Εγκατάσταση (μία φορά, Python 3.11+)

```powershell
python -m venv .venv
```

```powershell
.venv\Scripts\python -m pip install -r requirements.txt
```

```powershell
.venv\Scripts\python create_env.py
```

Μετά άνοιξε το `.env` και συμπλήρωσε:

| Ρύθμιση | Τι είναι |
|---|---|
| `DATABASE_PASSWORD` | Ο κωδικός του ρόλου `insightflow` στην PostgreSQL, μέσα στα μονά εισαγωγικά |
| `ANTHROPIC_API_KEY` | Προαιρετικό: κλειδί του Claude API. Χωρίς κανένα κλειδί το AI μένει ανενεργό |
| `GEMINI_API_KEY` | Προαιρετικό: κλειδί του Gemini API. Χρησιμοποιείται όταν λείπει το `ANTHROPIC_API_KEY` |
| `INSIGHTFLOW_DB_PATH` | Ο φάκελος που **περιέχει** το `insightflow_db`, αν δεν είναι δίπλα στο `app` |
| `FRONTEND_DIR` | Ο φάκελος `dist` του frontend. Κενό = μόνο το API |

Το `.env` έχει κωδικούς: μην το στείλεις πουθενά και μην το βάλεις στο Git.

## Εκκίνηση

```powershell
.venv\Scripts\python -m uvicorn app.main:create_app --factory --port 8000
```

Εφαρμογή: http://localhost:8000. Τεκμηρίωση API: http://localhost:8000/docs.
Οι πίνακες της βάσης δημιουργούνται αυτόματα.

## Tests

Σηκώνουν προσωρινή PostgreSQL, δεν αγγίζουν τη βάση σου και δεν καλούν κανένα AI API.
Χρειάζονται το `INSIGHTFLOW_DB_PATH` (ή το πακέτο δίπλα στο `app`).

```powershell
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

```powershell
.venv\Scripts\python -m pytest
```

## AI και δεδομένα

Στο Claude ή στο Gemini API στέλνονται μόνο συγκεντρωτικά στοιχεία: ονόματα στηλών, στατιστικά, KPI, σύνολα ανά
κατηγορία και ανά μήνα. Δεν στέλνονται γραμμές, ούτε τιμές από στήλες κειμένου με πάνω από 50
διαφορετικές τιμές (π.χ. ονόματα, email). Το μοντέλο ορίζεται στο `AI_MODEL` ή στο
`GEMINI_MODEL`. Στη δωρεάν χρήση του Gemini η Google μπορεί να χρησιμοποιεί ό,τι στέλνεται για να
βελτιώνει τα προϊόντα της, γι' αυτό μην ανεβάζεις ευαίσθητα δεδομένα.

## Αρχεία

| Αρχείο | Ρόλος |
|---|---|
| `app/main.py` | Endpoints, έλεγχος αιτημάτων, σφάλματα |
| `app/security.py` | Κωδικοί (Argon2) και tokens (JWT, 24 ώρες) |
| `app/ingest.py`, `app/convert.py` | Ανάγνωση και εξαγωγή CSV/XLSX, αναγνώριση τύπων |
| `app/stats.py`, `app/cleaning.py` | Στατιστικά και καθαρισμός |
| `app/ml.py` | Πρόβλεψη, ανωμαλίες, ομάδες |
| `app/estimate.py` | Εκτίμηση μιας στήλης από τις άλλες, χωρίς ημερομηνίες |
| `app/limits.py` | Όρια για δημόσιο demo. Ισχύουν μόνο με `PUBLIC_DEMO=1` |
| `app/report.py`, `app/fonts/` | Στιγμιότυπο report και PDF (γραμματοσειρά DejaVu Sans, για τα ελληνικά) |
| `app/ai.py` | Claude και Gemini API |
