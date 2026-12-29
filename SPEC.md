# InsightFlow: κοινές προδιαγραφές (contract v2)

Το v2 είναι **προσθετικό**: τα contract v1 και v1.1 και το interface του `insightflow_db`
μένουν όπως τα συμφώνησαν τα sessions. Όπου το σχέδιο του ChatGPT έχει άλλα ονόματα
endpoints (π.χ. `/analytics/{id}/kpis`, `/datasets/upload`), ισχύουν τα δικά μας του v1.

## Τεχνολογίες

| Μέρος | Τεχνολογίες |
|---|---|
| Frontend | React, TypeScript, Vite, React Router, Tailwind CSS, Recharts |
| Backend | Python, FastAPI, Pandas, NumPy, Scikit-learn, JWT |
| Βάση | PostgreSQL με SQL μέσω psycopg και αρχεία migration |

Απόκλιση από το ChatGPT: όχι SQLAlchemy/Alembic. Κάθε dataset έχει δικό του πίνακα με
δυναμικές στήλες, και ο υπάρχων κώδικας με psycopg το καλύπτει ήδη.

## Φάσεις

- **Α. MVP:** login/register, προφίλ, upload, λίστα datasets, Data Explorer, Data Cleaning,
  Analytics, αρχικό dashboard, responsive σχεδίαση.
- **Β. Μετά το MVP:** AI Insights, προβλέψεις/ανωμαλίες/ομάδες (v1.1), reports σε PDF.
- **Γ.** Docker και deployment.

Η φάση Β ξεκινά αφού το MVP δοκιμαστεί ολόκληρο.

## Νέα endpoints, φάση Α

Βάση `/api`, JSON, Bearer token. Σφάλματα `{detail}`: 401, 404 (και για ξένο dataset), 409, 422.
Γλώσσα κειμένων από το `Accept-Language`: `en` (προεπιλογή) ή `el`.
Τα ποσοστά είναι κλάσματα (0.12 = 12%). Κενές τιμές = `null`, ποτέ NaN.

### Λογαριασμός
- `PATCH /auth/me` `{name}` -> user
- `POST /auth/password` `{current_password, new_password}` -> 204. Λάθος τρέχων κωδικός -> 422.
- Logout: το frontend σβήνει το token.

### Dataset: επιπλέον πεδία
- `file_type`: `"csv" | "xlsx"`
- `parent_id`: `number | null`. Όχι null = καθαρισμένη έκδοση άλλου dataset.

### Αρχικό dashboard
- `GET /overview` -> `{total_datasets, total_rows, total_analyses, recent_activity:[{id, kind, dataset_id|null, dataset_name, created_at}]}`
- `kind`: `"upload" | "clean" | "analysis" | "report" | "delete"`. Το κείμενο το γράφει το frontend.
- `analysis` καταγράφεται όταν καλείται το summary ενός dataset, το πολύ μία φορά ανά dataset
  την ημέρα. `total_analyses` = πλήθος εγγραφών `analysis`.

### Data Explorer
- Preview: το υπάρχον `GET /datasets/{id}/rows?page=1&page_size=20`
- `GET /datasets/{id}/summary` ->
  `{rows, columns, missing_total, duplicate_rows, column_stats:[{name, type, missing, unique, mean, median, std, min, max}]}`
  - `mean`, `median`, `std` μόνο για number, αλλιώς null. `min`/`max` για number (αριθμός) και date (ISO).
  - `duplicate_rows` = γραμμές ίδιες με προηγούμενη σε όλες τις στήλες.
- `GET /datasets/{id}/correlations` -> `{columns:[], matrix:[[number|null]]}`, μόνο στήλες number.

### Data Cleaning
- `POST /datasets/{id}/clean` `{name?, steps:[...]}` -> 201
  `{dataset, before:{rows, columns, missing, duplicates}, after:{rows, columns, missing, duplicates}}`
- Δημιουργεί **νέο** dataset με `parent_id`. Το αρχικό δεν αλλάζει ποτέ.
- Τα steps εκτελούνται με τη σειρά, και κάθε ένα βλέπει το αποτέλεσμα του προηγούμενου:
  - `{op:"drop_duplicates"}`
  - `{op:"drop_missing", columns?:[]}` (χωρίς columns: όλες)
  - `{op:"fill_missing", column, method:"mean"|"median"|"mode"}` (mean/median μόνο number)
  - `{op:"rename_column", column, new_name}`
  - `{op:"change_type", column, type}` (ό,τι δεν μετατρέπεται γίνεται null)
  - `{op:"drop_column", column}`
  - `{op:"filter_rows", column, operator:"eq"|"ne"|"gt"|"gte"|"lt"|"lte"|"contains", value}`
- Άκυρο step, ή αποτέλεσμα χωρίς γραμμές ή στήλες -> 422 και δεν δημιουργείται τίποτα.
- Το config του αρχικού μεταφέρεται με τα νέα ονόματα. KPI σε στήλη που έφυγε ή δεν ταιριάζει αφαιρείται.
- `GET /datasets/{id}/cleaning-history` -> `[{dataset_id, name, steps, before, after, created_at}]`, νεότερα πρώτα.

### Analytics
- Bar, line, pie: το υπάρχον `/chart`.
- `POST /datasets/demo?kind=sales|staff|stock` -> 201 dataset με έτοιμα φανταστικά δεδομένα (προεπιλογή `sales`)
- `GET /datasets/{id}/scatter?x=&y=&limit=1000` -> `{points:[[x,y]], total}` (δείγμα αν total > limit)
- `GET /datasets/{id}/histogram?column=&bins=20` -> `{bins:[{from, to, count}]}`
- `GET /datasets/{id}/totals?measure=sum:Έσοδα&measure=count:` -> `{values:[...]}`, μία τιμή για κάθε `measure` (`agg:στήλη`, 1 έως 40). Χωρίς τιμές, `sum` και `avg` δίνουν `null` και `count` δίνει 0. Χωρίς `from`/`to` μετρούν και οι γραμμές χωρίς ημερομηνία, που δεν φαίνονται στο `/chart` ανά μήνα. Το χρησιμοποιεί η σελίδα Compare.
- Όλα δέχονται `from`, `to`, `filter` όπως το `/chart`.

## Νέα endpoints, φάση Β
- ML και AI: όπως στο v1.1. Το AI παίρνει μόνο συγκεντρωτικά στοιχεία, ποτέ ολόκληρο το dataset.
- `POST /datasets/{id}/ml/estimate/model` `{target, columns?, from?, to?, filters?}` -> `{target, rows, features, skipped, metrics:{mae, baseline_mae, margin}}`
- `POST /datasets/{id}/ml/estimate` `{target, columns?, values, from?, to?, filters?}` -> `{value, low, high, outside}`
- `POST /datasets/{id}/reports` `{title, from?, to?, filters?, insights?}` -> 201 report (`insights: true` προσθέτει σύνοψη από AI)
- `GET /reports` -> `[{id, title, dataset_id|null, dataset_name, created_at}]`
- `GET /reports/{id}` -> το ίδιο συν `content:{kpis, charts, insights}` (στιγμιότυπο)
- `GET /reports/{id}/pdf` -> αρχείο PDF με σωστά ελληνικά
- `DELETE /reports/{id}` -> 204

## Βάση: προσθήκες
Νέο migration `002_...sql`, χωρίς αλλαγή στο 001 αν έχει ήδη εφαρμοστεί.
- `datasets`: `file_type`, `parent_id` (FK, ON DELETE SET NULL), `cleaning` JSONB null (`{steps, before, after}`)
- `activity(id, user_id CASCADE, kind, dataset_id SET NULL, dataset_name, created_at)`
- `reports(id, user_id CASCADE, dataset_id SET NULL, dataset_name, title, content JSONB, created_at)`
- `create_dataset(..., file_type="csv", parent_id=None, cleaning=None)`. Το parent ανήκει στον ίδιο χρήστη, αλλιώς NotFound.
- `cleaning_history(user_id, dataset_id)`, `log_activity(user_id, kind, dataset_id, dataset_name)`, `overview(user_id)`
- `create_report`, `list_reports`, `get_report`, `delete_report`, όλα με `user_id`

Οι στατιστικές, ο καθαρισμός, το scatter και το histogram γίνονται με Pandas στο backend, πάνω στο `iter_rows`.

## Σελίδες frontend
| Σελίδα | Φάση |
|---|---|
| Login, Register | Α |
| Overview: σύνολα, πρόσφατα datasets, δραστηριότητα, γρήγορες ενέργειες | Α |
| My Datasets: αναζήτηση, ταξινόμηση, φίλτρο τύπου, μετονομασία, διαγραφή με επιβεβαίωση | Α |
| Upload: drag & drop, πρόοδος, μετά άνοιγμα στο Data Explorer | Α |
| Data Explorer: σύνολα, προεπισκόπηση, στήλες, στατιστικά | Α |
| Data Cleaning: επιλογή βημάτων, σύγκριση πριν/μετά, ιστορικό | Α |
| Analytics: KPI, line, bar, pie, scatter, histogram, συσχετίσεις, φίλτρα, επιλογή αξόνων | Α |
| Compare: δύο datasets δίπλα-δίπλα, ταίριασμα στηλών, κοινοί μήνες, κάρτες, γράφημα, στοιχεία αρχείων | Γ |
| Settings: προφίλ, κωδικός, KPI ανά dataset | Α |
| AI Insights, Predictions, Reports | Β |

Εκτός πρώτης έκδοσης: «Forgot password» (θέλει υπηρεσία email) και ειδοποιήσεις.

## Κανόνες
- Κάθε session γράφει μόνο στον δικό του φάκελο. Τη συνένωση την κάνει το γενικό κανάλι.
- Κωδικοί και κλειδιά μόνο σε τοπικό `.env`, ποτέ σε μηνύματα ή στον κώδικα.
- Κάθε endpoint με δεδομένα χρήστη έχει test ότι άλλος χρήστης παίρνει 404.
- Έτοιμο = περνούν τα tests και υπάρχει README με τις εντολές εκκίνησης.

## Διευκρινίσεις
- `cleaning-history`: περιέχει και το πώς φτιάχτηκε το ίδιο το dataset (και οι πρόγονοί του), όχι μόνο
  τις εκδόσεις που βγήκαν από αυτό. Η εγγραφή με `dataset_id` ίδιο με το τρέχον είναι η δική του.
- `overview.total_rows`: μετρά και τα καθαρισμένα datasets.
- Η «ημέρα» για την καταγραφή `analysis` είναι σε UTC.
