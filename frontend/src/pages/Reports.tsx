import { useState } from 'react';
import { api } from '../services/client';
import { ChartPanel } from '../components/ChartPanel';
import { KpiCards } from '../components/KpiCards';
import { Notice, PageHead } from '../components/ui';
import { errorText, formatLabel } from '../lib/format';
import { useDataset } from '../lib/workspace';

export function Reports() {
  const { dataset, scope } = useDataset();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (format: 'csv' | 'xlsx') => {
    setBusy(format); setError(null);
    try {
      const url = URL.createObjectURL(await api.exportFile(dataset.id, scope, format));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${dataset.name.replace(/\.(csv|xlsx)$/i, '').replace(/[\\/:*?"<>|]/g, '_')}.${format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) { setError(errorText(e)); } finally { setBusy(null); }
  };

  const applied = [
    scope.from && `από ${formatLabel(scope.from)}`, scope.to && `έως ${formatLabel(scope.to)}`,
    ...scope.filters.map((f) => `${f.column}: ${f.value}`),
  ].filter(Boolean).join(', ');
  const x = dataset.config.date_column ?? dataset.columns.find((c) => c.type !== 'number')?.name;

  return (
    <>
      <PageHead icon="file" tone="orange" title="Reports">{dataset.name} · {applied ? `Φίλτρα: ${applied}` : 'Όλα τα δεδομένα'}</PageHead>
      <div className="actions print:hidden">
        <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => download('xlsx')}>{busy === 'xlsx' ? 'Ετοιμάζεται…' : 'Λήψη Excel'}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => download('csv')}>{busy === 'csv' ? 'Ετοιμάζεται…' : 'Λήψη CSV'}</button>
        <button type="button" className="btn" onClick={() => window.print()}>Εκτύπωση ή PDF</button>
      </div>
      <p className="hint print:hidden">Τα αρχεία περιέχουν τις γραμμές που ταιριάζουν με τα φίλτρα. Η εκτύπωση περιέχει τα KPI και το γράφημα.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <KpiCards dataset={dataset} scope={scope} />
      {x && <ChartPanel dataset={dataset} scope={scope} initialX={x} />}
    </>
  );
}
