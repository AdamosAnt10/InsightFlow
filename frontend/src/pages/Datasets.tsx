import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IconTile } from '../components/Icon';
import { Notice, PageHead, Select } from '../components/ui';
import { errorText, formatDateTime, formatNumber, plain } from '../lib/format';
import { useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import type { Dataset } from '../services/types';
import { locale, t } from '../lib/i18n';

const SORTS: Record<string, { label: string; by: (a: Dataset, b: Dataset) => number }> = {
  newest: { label: t('Newest first', 'Νεότερα πρώτα'), by: (a, b) => b.created_at.localeCompare(a.created_at) },
  oldest: { label: t('Oldest first', 'Παλαιότερα πρώτα'), by: (a, b) => a.created_at.localeCompare(b.created_at) },
  name: { label: t('Name', 'Όνομα'), by: (a, b) => a.name.localeCompare(b.name, locale) },
  rows: { label: t('Most rows', 'Περισσότερες γραμμές'), by: (a, b) => b.rows - a.rows },
};

export function Datasets() {
  const w = useWorkspace();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [editing, setEditing] = useState<{ id: Dataset['id']; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Dataset['id'] | null>(null);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setMessage(null);
    try { setMessage({ kind: 'ok', text: await fn() }); } catch (e) { setMessage({ kind: 'error', text: errorText(e) }); } finally { setBusy(false); }
  };
  const shown = w.datasets.filter((d) => plain(d.name).includes(plain(search.trim())) && (!type || d.file_type === type)).sort(SORTS[sort].by);

  return (
    <>
      <PageHead icon="database" title={t('My datasets', 'Τα datasets μου')}>{t('Open a dataset to explore it.', 'Άνοιξε ένα dataset για να το εξερευνήσεις.')}</PageHead>
      <div className="card flex-row flex-wrap items-end gap-3 filter-row">
        <div className="field"><label htmlFor="search">{t('Search', 'Αναζήτηση')}</label><input id="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select label={t('Sort by', 'Ταξινόμηση')} value={sort} onChange={setSort} options={Object.entries(SORTS).map(([value, s]) => ({ value, label: s.label }))} />
        <Select label={t('Type', 'Τύπος')} value={type} onChange={setType} options={[{ value: '', label: t('All', 'Όλοι') }, { value: 'csv', label: 'CSV' }, { value: 'xlsx', label: 'Excel' }]} />
        <Link className="btn btn-primary" to="/upload">{t('Upload file', 'Ανέβασμα αρχείου')}</Link>
      </div>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
      {w.error && <Notice kind="error" onRetry={w.reload}>{w.error}</Notice>}
      {w.loading && !w.datasets.length && <div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div>}
      {!w.error && !w.loading && !shown.length && <p className="empty">{w.datasets.length ? t('No datasets match.', 'Κανένα dataset δεν ταιριάζει.') : t('You have not uploaded any data yet.', 'Δεν έχεις ανεβάσει ακόμα δεδομένα.')}</p>}
      <ul className="flex flex-col gap-2.5">
        {shown.map((d) => (
          <li key={d.id} className={`card flex-row flex-wrap items-center justify-between px-5 py-3.5${d.id === w.dataset?.id ? ' border-accent' : ''}`}>
            {editing?.id === d.id ? (
              <form className="flex flex-wrap gap-2" onSubmit={(e) => {
                e.preventDefault();
                const name = editing.name.trim();
                if (name) void run(async () => { w.upsert(await api.updateDataset(d.id, { name })); setEditing(null); return t('Name changed.', 'Το όνομα άλλαξε.'); });
              }}>
                <input className="flex-1 basis-50" aria-label={t('New name', 'Νέο όνομα')} autoFocus required value={editing.name} onChange={(e) => setEditing({ id: d.id, name: e.target.value })} />
                <button className="btn btn-primary btn-small" disabled={busy}>{t('Save', 'Αποθήκευση')}</button>
                <button type="button" className="btn btn-small" onClick={() => setEditing(null)}>{t('Cancel', 'Άκυρο')}</button>
              </form>
            ) : (
              <div className="flex min-w-0 flex-1 basis-56 items-center gap-3.5"><IconTile name={d.parent_id === null ? 'file' : 'sparkles'} tone={d.parent_id === null ? 'green' : 'orange'} small /><div className="flex min-w-0 flex-col break-words">
                <strong>{d.name}</strong>
                <span className="text-[.88rem] text-muted">{d.file_type === 'xlsx' ? 'Excel' : 'CSV'} · {formatNumber(d.rows)} {t('rows', 'γραμμές')} · {d.columns.length} {t('columns', 'στήλες')} · {formatDateTime(d.created_at)}{d.parent_id !== null && t(' · cleaned version', ' · καθαρισμένη έκδοση')}</span>
              </div></div>
            )}
            {deleting === d.id ? (
              <div className="actions" role="alert">
                <span>{t('Delete permanently?', 'Οριστική διαγραφή;')}</span>
                <button type="button" className="btn btn-danger btn-small" disabled={busy} onClick={() => run(async () => { await api.deleteDataset(d.id); w.remove(d.id); setDeleting(null); return t(`Deleted “${d.name}”.`, `Το «${d.name}» διαγράφηκε.`); })}>{t('Yes, delete', 'Ναι, διαγραφή')}</button>
                <button type="button" className="btn btn-small" onClick={() => setDeleting(null)}>{t('Cancel', 'Άκυρο')}</button>
              </div>
            ) : editing?.id !== d.id && (
              <div className="actions">
                <button type="button" className="btn btn-small" onClick={() => { w.selectDataset(String(d.id)); navigate('/explorer'); }}>{t('Open', 'Άνοιγμα')}</button>
                <button type="button" className="btn btn-small" onClick={() => setEditing({ id: d.id, name: d.name })}>{t('Rename', 'Μετονομασία')}</button>
                <button type="button" className="btn btn-small" onClick={() => setDeleting(d.id)}>{t('Delete', 'Διαγραφή')}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
