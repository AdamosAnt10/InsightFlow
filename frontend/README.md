# InsightFlow – Frontend

React + TypeScript (Vite, React Router, Tailwind CSS, Recharts). Χρειάζεται Node.js.

```
npm install
npm run dev:mock   # με ψεύτικα δεδομένα, χωρίς backend
npm run dev        # με το backend στο http://127.0.0.1:8000
npm run build      # έλεγχος τύπων και παραγωγή του dist/
```

Το `dist/` το σερβίρει το FastAPI μέσω της μεταβλητής `FRONTEND_DIR`.

- `src/services`: τύποι του API, client και ψεύτικο backend (δεν μπαίνει στο build)
- `src/lib`: σύνδεση χρήστη, ενεργό dataset, φίλτρα, μορφοποίηση
- `src/components`: πλαίσιο σελίδας (`Shell`), εικονίδια και εικόνες SVG (`Icon`, `Art`), γραφήματα, φίλτρα, KPI, πίνακες
- `src/pages`: Login, Αρχική, Datasets, Ανέβασμα, Data Explorer, Καθαρισμός, Analytics, Machine Learning, AI, Reports, Ρυθμίσεις
