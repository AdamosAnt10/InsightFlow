import { useState } from 'react';
import { setPair, type Pair } from '../lib/compare';
import { formatLabel, formatNumber, TYPE_LABEL } from '../lib/format';
import { t } from '../lib/i18n';
import { useQuery } from '../lib/useQuery';
import { api } from '../services/client';
import type { Dataset } from '../services/types';
import { EditButton, Notice, Select } from './ui';

const SHOWN = 12;
const listed = (names: string[], max: number) => names.slice(0, max).join(', ') + (names.length > max ? ` ${t(`and ${names.length - max} more`, `και ${names.length - max} ακόμα`)}` : '');

/** Ποιες στήλες συγκρίνονται. Ό,τι δεν ταίριαξε από το όνομα το ταιριάζει ο χρήστης. */
export function MatchEditor({ a, b, names, pairs, onPairs, usable }: {
  a: Dataset; b: Dataset; names: [string, string]; pairs: Pair[]; onPairs: (p: Pair[]) => void; usable: boolean;
}) {
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? !usable;
  const dates = a.config.date_column && b.config.date_column ? [a.config.date_column, b.config.date_column] : null;
  const rows = a.columns.filter((c) => c.type !== 'date' && b.columns.some((d) => d.type === c.type));
  return (
    <section className="card">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2>{t(`Matched columns: ${pairs.length}`, `Στήλες που ταιριάζουν: ${pairs.length}`)}</h2>
          {pairs.length > 0 && <p className="hint mt-1 wrap-anywhere">{listed(pairs.map((p) => (p.a === p.b ? p.a : `${p.a} = ${p.b}`)), SHOWN)}</p>}
        </div>
        <EditButton open={open} controls="match-editor" onClick={() => setOpen(!open)} />
      </div>
      <div id="match-editor" hidden={!open}>
        <p className="hint mb-3 wrap-anywhere">{t(`For each column of “${names[0]}”, choose the column of “${names[1]}” that means the same.`, `Για κάθε στήλη του «${names[0]}» διάλεξε τη στήλη του «${names[1]}» που σημαίνει το ίδιο.`)}{dates && ` ${t('Date columns are set in Settings.', 'Οι στήλες ημερομηνίας ορίζονται στις Ρυθμίσεις.')}`}</p>
        {rows.length ? (
          <div className="grid max-h-115 gap-3 overflow-y-auto p-1 sm:grid-cols-2 xl:grid-cols-3 [&_label]:wrap-anywhere [&_select]:w-full">
            {rows.map((c) => (
              <Select key={c.name} label={`${c.name} (${TYPE_LABEL[c.type]})`} value={pairs.find((p) => p.a === c.name)?.b ?? ''}
                onChange={(v) => { setOpen(true); onPairs(setPair(pairs, c.name, v, c.type)); }}
                options={[{ value: '', label: t('No match', 'Καμία') }, ...b.columns.filter((d) => d.type === c.type).map((d) => {
                  const used = pairs.find((p) => p.b === d.name && p.a !== c.name);
                  return { value: d.name, label: used ? t(`${d.name} (now with ${used.a})`, `${d.name} (τώρα με ${used.a})`) : d.name };
                })]} />
            ))}
          </div>
        ) : <p className="empty">{t('The files have no number or category columns of the same type.', 'Τα αρχεία δεν έχουν στήλες αριθμού ή κατηγορίας με ίδιο τύπο.')}</p>}
      </div>
    </section>
  );
}

/** period: undefined όσο φορτώνει, null χωρίς στήλη ημερομηνίας. */
export function FileFacts({ dataset, name, color, period, alone }: {
  dataset: Dataset; name: string; color: string; period: { first?: string; last?: string } | null | undefined; alone: string[];
}) {
  const q = useQuery((s) => api.summary(dataset.id, s), [dataset.id]);
  const slow = (v: number | undefined) => (v !== undefined ? formatNumber(v) : q.error ? '–' : t('Loading…', 'Φόρτωση…'));
  const facts = [
    [t('Rows', 'Γραμμές'), formatNumber(dataset.rows)], [t('Columns', 'Στήλες'), formatNumber(dataset.columns.length)],
    [t('Missing values', 'Κενές τιμές'), slow(q.data?.missing_total)], [t('Duplicate rows', 'Διπλές γραμμές'), slow(q.data?.duplicate_rows)],
    [t('Period', 'Περίοδος'), period === undefined ? '…' : period?.first && period.last ? `${formatLabel(period.first)} – ${formatLabel(period.last)}` : t('No dates', 'Χωρίς ημερομηνίες')],
    [t('Columns only in this file', 'Στήλες μόνο σε αυτό'), alone.length ? listed(alone, 30) : t('None', 'Καμία')],
  ];
  return (
    <div className="min-w-0">
      <h3 className="flex items-start gap-2 font-semibold"><i className="mt-1.5 size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} /><span className="min-w-0 wrap-anywhere">{name}</span></h3>
      <dl className="mt-2 divide-y divide-line">{facts.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 py-2"><dt className="shrink-0 text-muted max-sm:max-w-32">{label}</dt><dd className="min-w-0 text-right tabular-nums wrap-anywhere">{value}</dd></div>
      ))}</dl>
      {q.error && <Notice kind="error" onRetry={q.reload}>{q.error}</Notice>}
    </div>
  );
}
