import { useState } from 'react';
import { api } from '../services/client';
import type { Dataset } from '../services/types';
import { formatLabel } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE, useWorkspace } from '../lib/workspace';
import { t } from '../lib/i18n';
import { Select } from './ui';

const PRESETS = [
  { value: 'all', label: t('All', 'Όλες') }, { value: '7', label: t('Last 7 days', 'Τελευταίες 7 ημέρες') }, { value: '30', label: t('Last 30 days', 'Τελευταίες 30 ημέρες') },
  { value: '90', label: t('Last 90 days', 'Τελευταίες 90 ημέρες') }, { value: 'custom', label: t('Custom', 'Προσαρμοσμένο') },
];

function CategoryFilter({ dataset, column }: { dataset: Dataset; column: string }) {
  const { scope, setScope } = useWorkspace();
  const q = useQuery((s) => api.columnValues(dataset.id, column, s), [dataset.id, column]);
  const used = new Set(scope.filters.filter((f) => f.column === column).map((f) => f.value));
  const values = (q.data ?? []).filter((v): v is string => v !== null && !used.has(String(v)));
  return (
    <Select
      label={column} value="" disabled={!values.length}
      onChange={(v) => v && setScope({ ...scope, filters: [...scope.filters, { column, value: v }] })}
      options={[{ value: '', label: q.error ? t('Not available', 'Μη διαθέσιμο') : used.size ? t('Add another…', 'Πρόσθεσε κι άλλο…') : t('All', 'Όλα') }, ...values.map((v) => ({ value: String(v), label: String(v) }))]}
    />
  );
}

export function FilterBar() {
  const { dataset, scope, setScope } = useWorkspace();
  const [preset, setPreset] = useState(scope.from || scope.to ? 'custom' : 'all');
  const dateColumn = dataset?.config.date_column ?? null;
  // Οι περίοδοι μετρούν από την τελευταία ημερομηνία του αρχείου, γιατί τα δεδομένα μπορεί να είναι παλιά.
  const extent = useQuery(async (s) => {
    const { labels } = await api.chart(dataset!.id, EMPTY_SCOPE, { x: dateColumn!, agg: 'count', interval: 'day' }, s);
    return labels.length ? { first: labels[0].slice(0, 10), last: labels[labels.length - 1].slice(0, 10) } : null;
  }, [dataset?.id, dateColumn], !!dataset && !!dateColumn);
  if (!dataset) return null;

  const pick = (v: string) => {
    setPreset(v);
    if (v === 'all') setScope({ ...scope, from: '', to: '' });
    else if (v !== 'custom' && extent.data) {
      const from = new Date(Date.parse(extent.data.last) - (Number(v) - 1) * 86400000).toISOString().slice(0, 10);
      setScope({ ...scope, from, to: extent.data.last });
    }
  };
  const setDate = (key: 'from' | 'to', v: string) => {
    const next = { ...scope, [key]: v };
    if (next.from && next.to && next.from > next.to) next[key === 'from' ? 'to' : 'from'] = v;
    setPreset('custom');
    setScope(next);
  };
  const categories = dataset.columns.filter((c) => c.type === 'category');
  const active = scope.from || scope.to || scope.filters.length;

  return (
    <section className="card gap-2.5 print:hidden" aria-label={t('Filters', 'Φίλτρα')}>
      <div className="filter-row">
        {dateColumn && (
          <>
            <Select label={t('Period', 'Περίοδος')} value={preset} onChange={pick} options={PRESETS.map((p) => p)} disabled={!extent.data} />
            <div className="field"><label htmlFor="f-from">{t('From', 'Από')}</label>
              <input id="f-from" type="date" value={scope.from} min={extent.data?.first} max={extent.data?.last} onChange={(e) => setDate('from', e.target.value)} /></div>
            <div className="field"><label htmlFor="f-to">{t('To', 'Έως')}</label>
              <input id="f-to" type="date" value={scope.to} min={extent.data?.first} max={extent.data?.last} onChange={(e) => setDate('to', e.target.value)} /></div>
          </>
        )}
        {categories.map((c) => <CategoryFilter key={c.name} dataset={dataset} column={c.name} />)}
        {!!active && <button type="button" className="btn" onClick={() => { setPreset('all'); setScope(EMPTY_SCOPE); }}>{t('Clear', 'Καθαρισμός')}</button>}
      </div>
      {scope.filters.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {scope.filters.map((f) => (
            <li key={`${f.column}:${f.value}`} className="flex items-center gap-1.5 rounded-full bg-accent-wash px-3 py-1 text-[.88rem]">
              {f.column}: {f.value}
              <button type="button" className="-mr-2 size-6 rounded-full hover:bg-hover" aria-label={`${t('Remove filter', 'Αφαίρεση φίλτρου')} ${f.column}: ${f.value}`} onClick={() => setScope({ ...scope, filters: scope.filters.filter((x) => x !== f) })}>×</button>
            </li>
          ))}
        </ul>
      )}
      {extent.data && <p className="hint">{t('The file has data from', 'Το αρχείο έχει δεδομένα από')} {formatLabel(extent.data.first)} {t('to', 'έως')} {formatLabel(extent.data.last)}.</p>}
    </section>
  );
}
