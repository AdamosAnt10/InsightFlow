import { useState } from 'react';
import { ChartPanel } from '../components/ChartPanel';
import { IconTile } from '../components/Icon';
import { KpiCards } from '../components/KpiCards';
import { RequireDataset } from '../components/RequireDataset';
import { Loadable, Notice, PageHead } from '../components/ui';
import { saveFile } from '../lib/download';
import { errorText, formatDateTime, formatLabel } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useDataset } from '../lib/workspace';
import { api } from '../services/client';
import type { ReportItem } from '../services/types';
import { t } from '../lib/i18n';

type Message = { kind: 'ok' | 'error'; text: string } | null;

function NewReport({ onSaved }: { onSaved: () => void }) {
  const { dataset, scope } = useDataset();
  const [title, setTitle] = useState('');
  const [withAi, setWithAi] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const ai = useQuery((s) => api.aiStatus(s), []);

  const run = async (name: string, fn: () => Promise<Message>) => {
    setBusy(name); setMessage(null);
    try { setMessage(await fn()); } catch (e) { setMessage({ kind: 'error', text: errorText(e) }); } finally { setBusy(null); }
  };
  const exportRows = (format: 'csv' | 'xlsx') => run(format, async () => {
    saveFile(await api.exportFile(dataset.id, scope, format), dataset.name.replace(/\.(csv|xlsx)$/i, ''), format);
    return null;
  });

  const applied = [
    scope.from && t(`from ${formatLabel(scope.from)}`, `από ${formatLabel(scope.from)}`), scope.to && t(`to ${formatLabel(scope.to)}`, `έως ${formatLabel(scope.to)}`),
    ...scope.filters.map((f) => `${f.column}: ${f.value}`),
  ].filter(Boolean).join(', ');
  const x = dataset.config.date_column ?? dataset.columns.find((c) => c.type !== 'number')?.name;

  return (
    <>
      <PageHead icon="file" tone="orange" title="Reports">{dataset.name} · {applied ? t(`Filters: ${applied}`, `Φίλτρα: ${applied}`) : t('All data', 'Όλα τα δεδομένα')}</PageHead>
      <section className="card print:hidden">
        <h2>{t('New report', 'Νέο report')}</h2>
        <form className="filter-row" onSubmit={(e) => {
          e.preventDefault();
          const name = title.trim();
          if (name) void run('save', async () => {
            await api.createReport(dataset.id, scope, { title: name, insights: withAi });
            setTitle(''); onSaved();
            return { kind: 'ok', text: t(`Saved the report “${name}”. You can find it in the list below.`, `Το report «${name}» αποθηκεύτηκε. Θα το βρεις στη λίστα πιο κάτω.`) };
          });
        }}>
          <div className="field flex-1 basis-60"><label htmlFor="report-title">{t('Title', 'Τίτλος')}</label><input id="report-title" required maxLength={200} placeholder={t('e.g. November sales', 'π.χ. Πωλήσεις Νοεμβρίου')} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <button className="btn btn-primary" disabled={!!busy}>{busy === 'save' ? (withAi ? t('Writing the summary…', 'Γράφεται η σύνοψη…') : t('Saving…', 'Αποθηκεύεται…')) : t('Save report', 'Αποθήκευση report')}</button>
        </form>
        {ai.data?.enabled && <div className="checks"><label><input type="checkbox" checked={withAi} disabled={!!busy} onChange={(e) => setWithAi(e.target.checked)} />{t('With an AI summary (can take up to a minute)', 'Με σύνοψη από AI (μπορεί να πάρει έως ένα λεπτό)')}</label></div>}
        <p className="hint">{t('Keeps the KPIs and charts as they are now, with your current filters. It does not change if the data changes later.', 'Κρατά τα KPI και τα γραφήματα όπως είναι τώρα, με τα φίλτρα που έχεις βάλει. Δεν αλλάζει αν αλλάξουν αργότερα τα δεδομένα.')}</p>
        {message && <Notice kind={message.kind}>{message.text}</Notice>}
      </section>
      <div className="actions print:hidden">
        <button type="button" className="btn" disabled={!!busy} onClick={() => exportRows('xlsx')}>{busy === 'xlsx' ? t('Preparing…', 'Ετοιμάζεται…') : t('Download Excel', 'Λήψη Excel')}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => exportRows('csv')}>{busy === 'csv' ? t('Preparing…', 'Ετοιμάζεται…') : t('Download CSV', 'Λήψη CSV')}</button>
        <button type="button" className="btn" onClick={() => window.print()}>{t('Print page', 'Εκτύπωση σελίδας')}</button>
      </div>
      <p className="hint print:hidden">{t('The Excel and CSV files contain the rows that match the filters.', 'Τα Excel και CSV περιέχουν τις γραμμές που ταιριάζουν με τα φίλτρα.')}</p>
      <KpiCards dataset={dataset} scope={scope} />
      {x && <ChartPanel dataset={dataset} scope={scope} initialX={x} />}
    </>
  );
}

function SavedReports({ query }: { query: ReturnType<typeof useQuery<ReportItem[]>> }) {
  const [busy, setBusy] = useState<{ id: ReportItem['id']; what: 'pdf' | 'delete' } | null>(null);
  const [deleting, setDeleting] = useState<ReportItem['id'] | null>(null);
  const [message, setMessage] = useState<Message>(null);

  const run = async (id: ReportItem['id'], what: 'pdf' | 'delete', fn: () => Promise<Message>) => {
    setBusy({ id, what }); setMessage(null);
    try { setMessage(await fn()); } catch (e) { setMessage({ kind: 'error', text: errorText(e) }); } finally { setBusy(null); }
  };

  return (
    <section className="card print:hidden">
      <h2>{t('Saved reports', 'Αποθηκευμένα reports')}</h2>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
      <Loadable query={query} height={80}>
        {(reports) => (reports.length ? (
          <ul className="flex flex-col divide-y divide-edge">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 flex-1 basis-56 items-center gap-3.5"><IconTile name="file" tone="orange" small /><div className="flex min-w-0 flex-col break-words">
                  <strong>{r.title}</strong>
                  <span className="text-[.88rem] text-muted">{r.dataset_name} · {formatDateTime(r.created_at)}</span>
                </div></div>
                {deleting === r.id ? (
                  <div className="actions" role="alert">
                    <span>{t('Delete permanently?', 'Οριστική διαγραφή;')}</span>
                    <button type="button" className="btn btn-danger btn-small" disabled={!!busy} onClick={() => run(r.id, 'delete', async () => { await api.deleteReport(r.id); setDeleting(null); query.reload(); return { kind: 'ok', text: t(`Deleted the report “${r.title}”.`, `Το report «${r.title}» διαγράφηκε.`) }; })}>{t('Yes, delete', 'Ναι, διαγραφή')}</button>
                    <button type="button" className="btn btn-small" onClick={() => setDeleting(null)}>{t('Cancel', 'Άκυρο')}</button>
                  </div>
                ) : (
                  <div className="actions">
                    <button type="button" className="btn btn-primary btn-small" aria-label={t(`Download PDF: ${r.title}`, `Λήψη PDF: ${r.title}`)} disabled={!!busy} onClick={() => run(r.id, 'pdf', async () => { saveFile(await api.reportPdf(r.id), r.title, 'pdf'); return null; })}>{busy?.id === r.id && busy.what === 'pdf' ? t('Preparing…', 'Ετοιμάζεται…') : t('Download PDF', 'Λήψη PDF')}</button>
                    <button type="button" className="btn btn-small" aria-label={t(`Delete: ${r.title}`, `Διαγραφή: ${r.title}`)} onClick={() => setDeleting(r.id)}>{t('Delete', 'Διαγραφή')}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="empty">{t('You have not saved any reports yet.', 'Δεν έχεις αποθηκεύσει ακόμα κάποιο report.')}</p>)}
      </Loadable>
    </section>
  );
}

/** Τα αποθηκευμένα μένουν διαθέσιμα και χωρίς dataset, γιατί δεν χάνονται όταν αυτό διαγραφεί. */
export function Reports() {
  const saved = useQuery((s) => api.reports(s), []);
  return (
    <>
      <RequireDataset filters><NewReport onSaved={saved.reload} /></RequireDataset>
      <SavedReports query={saved} />
    </>
  );
}
