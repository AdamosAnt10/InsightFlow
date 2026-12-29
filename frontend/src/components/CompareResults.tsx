import { useState } from 'react';
import { changeText, type Pair, type SharedMeasure } from '../lib/compare';
import { formatLabel, formatNumber, formatShort, formatValue } from '../lib/format';
import { addMonths } from '../lib/home';
import { t } from '../lib/i18n';
import { useQuery } from '../lib/useQuery';
import { api } from '../services/client';
import type { ChartData, Dataset, Scope } from '../services/types';
import { DataChart } from './Charts';
import { Loadable, Select } from './ui';

interface Sides { a: Dataset; b: Dataset; names: [string, string]; scopes: readonly [Scope, Scope]; measures: SharedMeasure[] }

/** Το API δέχεται έως 40 νούμερα μαζί. */
const MAX_CARDS = 40;

export function CompareCards({ a, b, names, scopes, measures }: Sides) {
  const q = useQuery(async (s) => {
    const shown = measures.slice(0, MAX_CARDS);
    const [first, second] = await Promise.all([
      api.totals(a.id, scopes[0], shown.map((m) => ({ agg: m.agg, column: m.a })), s), api.totals(b.id, scopes[1], shown.map((m) => ({ agg: m.agg, column: m.b })), s),
    ]);
    // Όλα μαζί, ώστε ονόματα και τιμές να αλλάζουν ταυτόχρονα.
    return { names, cards: shown.map((m, i) => ({ m, values: [first[i], second[i]] })) };
  }, [a.id, b.id, names[0], names[1], scopes, measures]);
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={t('Key numbers', 'Βασικά νούμερα')}>
      <p className="hint">{t('The change shows the second dataset compared with the first.', 'Η αλλαγή δείχνει το δεύτερο dataset σε σχέση με το πρώτο.')}</p>
      <Loadable query={q} height={150}>
        {(d) => (
          <ul className="grid gap-3 sm:grid-cols-2 md:gap-5 xl:grid-cols-4">{d.cards.map(({ m, values }) => (
            <li key={m.key} className="card gap-2.5">
              <h2 className="text-[1rem] wrap-anywhere">{m.label}</h2>
              <dl className="flex flex-col gap-1.5">{values.map((v, i) => (
                <div key={i} className="flex items-baseline justify-between gap-3">
                  <dt className="flex min-w-0 items-center gap-2 text-[.88rem] text-muted"><i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: `var(--s${i + 1})` }} /><span className="line-clamp-2 wrap-anywhere" title={d.names[i]}>{d.names[i]}</span></dt>
                  <dd className="shrink-0 text-[1.2rem] font-semibold tabular-nums" title={formatValue(v, m.format)}>{formatShort(v, m.format, 1e7)}</dd>
                </div>
              ))}</dl>
              <p className="mt-auto border-t border-line pt-2 text-[.9rem]">{changeText(values[0], values[1], m.format)}</p>
            </li>
          ))}</ul>
        )}
      </Loadable>
    </section>
  );
}

/** Βάζει και τους μήνες που δεν έχουν γραμμές, ώστε ο άξονας να μην πηδάει. Πολύ μεγάλο εύρος σημαίνει λάθος ημερομηνία και μένει όπως είναι. */
function everyMonth(labels: string[]) {
  const all = labels.slice(0, 1);
  while (all.length && all.length < 1200 && all[all.length - 1] < labels[labels.length - 1]) all.push(addMonths(all[all.length - 1], 1));
  return all[all.length - 1] === labels[labels.length - 1] ? all : labels;
}

const MONTH = 'month';
const byColumn = (p: Pair) => `c:${p.a}`;

/** Ενώνει τις απαντήσεις των δύο αρχείων σε κοινές ετικέτες. moved, μόνο για μήνες: η ετικέτα του δεύτερου όπως λέγεται στο πρώτο. */
function join(first: ChartData, second: ChartData, names: [string, string], moved?: (label: string) => string): ChartData {
  const values = [first, second].map((d, i) => new Map(d.labels.map((l, j) => [i && moved ? moved(l) : l, d.series[0]?.values[j] ?? null])));
  const found = [...new Set(values.flatMap((v) => [...v.keys()]))].sort();
  const labels = moved ? everyMonth(found) : found;
  return { labels, series: names.map((name, i) => ({ name, values: labels.map((l) => values[i].get(l) ?? null) })) };
}

export function CompareChart({ a, b, names, scopes, measures, pairs, monthly, years, undated }: Sides & { pairs: Pair[]; monthly: boolean; years: number; undated: [number, number] }) {
  const [measureKey, setMeasureKey] = useState('');
  // Και οι δύο στήλες, ώστε η επιλογή να μένει όταν αλλάζει η σειρά των αρχείων.
  const [by, setBy] = useState<{ month: boolean; columns: string[] } | null>(null);
  const categories = pairs.filter((p) => p.type === 'category');
  const m = measures.find((x) => x.key === measureKey) ?? measures.find((x) => x.agg !== 'count') ?? measures[0];
  const wanted = by && !by.month ? categories.find((p) => by.columns.includes(p.a) && by.columns.includes(p.b)) : undefined;
  const month = monthly && !wanted;

  const q = useQuery(async (s) => {
    const get = (x: [string, string], interval?: 'month') => Promise.all([
      api.chart(a.id, scopes[0], { x: x[0], y: m.a ?? undefined, agg: m.agg, interval }, s), api.chart(b.id, scopes[1], { x: x[1], y: m.b ?? undefined, agg: m.agg, interval }, s),
    ]);
    const base = { m, names, years, axis: [a.id, b.id].join('|') };
    if (month) {
      const [first, second] = await get([a.config.date_column!, b.config.date_column!], 'month');
      return { ...base, pair: null, data: join(first, second, names, (l) => addMonths(l, -12 * years)) };
    }
    let pair = wanted;
    if (!pair) {
      // Προτίμησε στήλη με λίγες τιμές που υπάρχουν και στα δύο αρχεία: κωδικοί και ονόματα δεν δίνουν χρήσιμες ομάδες.
      const some = categories.slice(0, 5);
      const values = await Promise.all(some.map((p) => Promise.all([api.columnValues(a.id, p.a, s), api.columnValues(b.id, p.b, s)])));
      const shared = some.filter((_, i) => values[i][0].some((v) => values[i][1].includes(v)));
      pair = shared.find((p) => { const n = values[some.indexOf(p)][0].length; return n >= 2 && n <= 12; }) ?? shared[0] ?? categories[0];
    }
    const [first, second] = await get([pair.a, pair.b]);
    return { ...base, pair, data: join(first, second, names) };
  }, [a.id, b.id, names[0], names[1], scopes, m.key, m.label, m.format, month, years, wanted?.a, wanted?.b, month ? '' : JSON.stringify(categories)]);

  const pair = wanted ?? q.data?.pair ?? undefined;
  const options = [...(monthly ? [{ value: MONTH, label: t('Month', 'Μήνας') }] : []), ...categories.map((p) => ({ value: byColumn(p), label: p.a === p.b ? p.a : `${p.a} = ${p.b}` }))];
  const title = q.data ? `${q.data.m.label} ${q.data.pair ? `${t('by', 'ανά')} ${q.data.pair.a}` : t('by month', 'ανά μήνα')}` : m.label;
  return (
    <section className="card">
      <h2 className="wrap-anywhere">{title}</h2>
      <div className="filter-row print:hidden">
        <Select label={t('Number', 'Νούμερο')} value={m.key} onChange={setMeasureKey} options={measures.map((x) => ({ value: x.key, label: x.label }))} />
        <Select label={t('By', 'Ανά')} value={month ? MONTH : pair ? byColumn(pair) : ''} options={options}
          onChange={(v) => { const p = categories.find((c) => byColumn(c) === v); setBy(p ? { month: false, columns: [p.a, p.b] } : { month: true, columns: [] }); }} />
      </div>
      <Loadable query={q} height={300}>
        {(d) => {
          // «Ιαν 2025 / 2026» όταν συγκρίνονται διαφορετικά έτη.
          const monthLabel = (l: string) => formatLabel(l, true) + (d.years ? ` / ${Number(l.slice(0, 4)) + d.years}` : '');
          // Το key ξαναρχίζει τα χρώματα: το πρώτο αρχείο είναι πάντα μπλε και το δεύτερο πορτοκαλί.
          return <DataChart key={d.axis} data={d.data} kind={d.pair ? 'bar' : 'line'} measure={d.m.label} format={d.m.format} xLabel={d.pair ? d.pair.a : t('Month', 'Μήνας')} labelOf={d.pair ? undefined : monthLabel} />;
        }}
      </Loadable>
      {month && undated.some((n) => n > 0) && (
        <p className="hint wrap-anywhere">{t('Rows without a date count in the cards but not in this chart:', 'Οι γραμμές χωρίς ημερομηνία μετρούν στις κάρτες αλλά όχι σε αυτό το γράφημα:')} {undated.map((n, i) => (n > 0 ? `${names[i]}: ${formatNumber(n)}` : '')).filter(Boolean).join(', ')}.</p>
      )}
    </section>
  );
}
