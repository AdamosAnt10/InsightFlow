import { useId, useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatLabel, formatNumber, formatTick, formatValue } from '../lib/format';
import { addMonths, mainMeasure, monthScope, rowMeasure } from '../lib/home';
import { t } from '../lib/i18n';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE } from '../lib/workspace';
import { api } from '../services/client';
import type { Dataset } from '../services/types';
import { axis, ChartFrame, forecastPoints, Legend, margin, Tip } from './Charts';
import { Icon } from './Icon';
import { asOptions, Loadable } from './ui';

const CardHead = ({ icon, title, options, value, onChange, label }: {
  icon: 'trend' | 'bars'; title: string; label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="flex min-w-0 items-center gap-2.5 break-words"><Icon name={icon} className="size-6 text-accent-ink" />{title}</h2>
    {options.length > 1 && <select aria-label={label} className="max-w-48" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
  </div>
);

const ACTUAL = { name: t('Actual', 'Πραγματικά'), color: 'var(--s1)' };
const FORECAST = { name: t('Forecast, range shaded', 'Πρόβλεψη, με σκίαση το εύρος'), color: 'var(--s2)' };

/** regular: το αρχείο έχει συνεχόμενους μήνες, άρα έχει νόημα και πρόβλεψη. */
export function TrendCard({ dataset, regular }: { dataset: Dataset; regular: boolean }) {
  const [months, setMonths] = useState('12');
  const gradient = useId();
  const date = dataset.config.date_column!;
  const m = mainMeasure(dataset);
  const q = useQuery(async (s) => {
    const get = (interval: 'month' | 'day') => api.chart(dataset.id, EMPTY_SCOPE, { x: date, y: m.y, agg: m.agg, interval }, s);
    const plain = (d: Awaited<ReturnType<typeof get>>) => forecastPoints({ labels: d.labels, actual: d.series[0]?.values ?? [], predicted: [], lower: [], upper: [] });
    const monthly = await get('month');
    // Με έναν ή δύο μήνες δεν φαίνεται τάση, οπότε δείχνουμε ημέρες.
    return monthly.labels.length > 2 ? { points: plain(monthly), monthly: true } : { points: plain(await get('day')), monthly: false };
  }, [dataset.id, dataset.config]);
  // Χωριστά, για να μην περιμένει το γράφημα την πρόβλεψη. Χωρίς αρκετούς μήνες το backend δεν δίνει, και μένουν τα πραγματικά.
  const f = useQuery(async (s) => ({ config: dataset.config, points: forecastPoints(await api.forecast(dataset.id, EMPTY_SCOPE, { y: m.y, agg: m.agg, interval: 'month', periods: 3 }, s)) }), [dataset.id, dataset.config], regular);
  const forecast = q.data?.monthly && !q.loading && f.data?.config === dataset.config ? f.data.points : null;
  const monthly = q.data?.monthly ?? true;
  return (
    <section className="card">
      <CardHead icon="trend" title={`${m.label} ${forecast ? t('and forecast', 'και πρόβλεψη') : monthly ? t('by month', 'ανά μήνα') : t('by day', 'ανά ημέρα')}`} label={t('Trend period', 'Περίοδος τάσης')} value={months} onChange={setMonths}
        options={monthly ? [{ value: '6', label: t('Last 6 months', 'Τελευταίοι 6 μήνες') }, { value: '12', label: t('Last 12 months', 'Τελευταίοι 12 μήνες') }, { value: '', label: t('All months', 'Όλοι οι μήνες') }] : []} />
      <Loadable query={q} height={290}>
        {(data) => {
          const d = { monthly: data.monthly, points: forecast ?? data.points, forecast: !!forecast };
          const lastActual = d.points.filter((p) => p.actual !== null).pop()?.label;
          const from = d.monthly && months && lastActual ? addMonths(lastActual.slice(0, 7), 1 - Number(months)) : '';
          const points = d.points.filter((p) => p.label >= from);
          if (!points.length) return <p className="empty">{t('There is no data with a date.', 'Δεν υπάρχουν δεδομένα με ημερομηνία.')}</p>;
          const value = (v: number | null) => formatValue(v, m.format);
          const half = points.find((p) => p.actual !== null && p.predicted !== null);
          return (
            <ChartFrame
              head={[d.monthly ? t('Month', 'Μήνας') : t('Day', 'Ημέρα'), m.label, ...(d.forecast ? [t('Forecast', 'Πρόβλεψη'), t('Lower limit', 'Κάτω όριο'), t('Upper limit', 'Άνω όριο')] : [])]}
              rows={points.map((p) => [formatLabel(p.label, d.monthly), value(p.actual), ...(d.forecast ? [value(p.predicted), value(p.band?.[0] ?? null), value(p.band?.[1] ?? null)] : [])])}
              legend={d.forecast ? <Legend line items={[ACTUAL, FORECAST]} /> : undefined}
              note={half && t(`${formatLabel(half.label, true)} is not complete yet, so its forecast is shown too.`, `Ο μήνας ${formatLabel(half.label, true)} δεν έχει ολοκληρωθεί, γι' αυτό φαίνεται και η πρόβλεψή του.`)}
              chart={
                <ResponsiveContainer width="100%" height={270}>
                  <ComposedChart data={points} margin={{ ...margin, right: 24 }}>
                    <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--s1)" stopOpacity={0.35} /><stop offset="1" stopColor="var(--s1)" stopOpacity={0.03} /></linearGradient></defs>
                    <CartesianGrid stroke="var(--grid)" vertical={false} />
                    <XAxis dataKey="label" tickFormatter={(v: string) => formatLabel(v, d.monthly)} minTickGap={24} {...axis} />
                    <YAxis tickFormatter={(v: number) => (m.format === 'percent' ? formatValue(v, 'percent') : formatTick(v))} width={64} {...axis} axisLine={false} />
                    <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--axis)' }} content={({ active, payload }) => {
                      const p = active && (payload?.[0]?.payload as (typeof points)[number] | undefined);
                      return p ? <Tip title={formatLabel(p.label, d.monthly)} entries={[
                        ...(p.actual !== null ? [{ name: m.label, color: ACTUAL.color, value: value(p.actual) }] : []),
                        ...(p.predicted !== null ? [{ name: t('Forecast', 'Πρόβλεψη'), color: FORECAST.color, value: value(p.predicted) }] : []),
                      ]} /> : null;
                    }} />
                    <Area dataKey="actual" stroke="var(--s1)" strokeWidth={2.5} fill={`url(#${gradient})`} isAnimationActive={false}
                      dot={points.length === 1 ? { r: 4.5, fill: 'var(--s1)', fillOpacity: 1 } : false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} />
                    {d.forecast && <Area dataKey="shade" fill="var(--s2)" fillOpacity={0.15} stroke="none" activeDot={false} isAnimationActive={false} />}
                    {d.forecast && <Line dataKey="line" stroke="var(--s2)" strokeWidth={2.5} strokeDasharray="6 4" dot={false} activeDot={false} isAnimationActive={false} />}
                  </ComposedChart>
                </ResponsiveContainer>
              } />
          );
        }}
      </Loadable>
    </section>
  );
}

const TOP = 8;
/** Το κύριο νούμερο (ή το πλήθος γραμμών) ανά τιμή μιας κατηγορίας. nth: ποια κατάλληλη κατηγορία να ξεκινήσει. */
export function BreakdownCard({ dataset, month, rows, nth = 0 }: { dataset: Dataset; month: string; rows?: boolean; nth?: number }) {
  const categories = dataset.columns.filter((c) => c.type === 'category').map((c) => c.name);
  const [chosen, setChosen] = useState('');
  const m = rows ? rowMeasure(dataset) : mainMeasure(dataset);
  const q = useQuery(async (s) => {
    let column = chosen;
    if (!column) {
      // Προτίμησε στήλη με λίγες τιμές: ονόματα ή κωδικοί δεν δίνουν χρήσιμες ομάδες.
      const sizes = await Promise.all(categories.slice(0, 5).map((c) => api.columnValues(dataset.id, c, s).then((v) => v.length)));
      const good = categories.filter((_, i) => sizes[i] >= 2 && sizes[i] <= 12);
      column = good[nth] ?? good[0] ?? categories[0];
    }
    return { column, m, data: await api.chart(dataset.id, month ? monthScope(month) : EMPTY_SCOPE, { x: column, y: m.y, agg: m.agg }, s) };
  }, [dataset.id, dataset.config, chosen, month, rows, nth]);
  const column = chosen || q.data?.column || '';
  return (
    <section className="card">
      <CardHead icon="bars" title={column ? `${m.label} ${t('by', 'ανά')} ${column}` : m.label} label={t('Category column', 'Στήλη κατηγορίας')} value={column} onChange={setChosen} options={asOptions(categories)} />
      <Loadable query={q} height={250}>
        {(d) => {
          const all = d.data.labels.map((name, i) => ({ name, value: d.data.series[0]?.values[i] ?? null }))
            .filter((x): x is { name: string; value: number } => x.value !== null).sort((a, b) => b.value - a.value);
          if (!all.length) return <p className="empty">{t('No data for this period.', 'Δεν υπάρχουν δεδομένα για αυτή την περίοδο.')}</p>;
          const max = Math.max(...all.map((x) => Math.abs(x.value))) || 1;
          const total = all.reduce((a, x) => a + x.value, 0);
          // Μερίδια μόνο όταν οι τιμές αθροίζονται σε ένα σύνολο: όχι σε μέσους όρους ή με αρνητικά.
          const share = d.m.agg !== 'avg' && total > 0 && all.every((x) => x.value >= 0) ? (v: number) => `${formatNumber(Math.round((v / total) * 1000) / 10)}%` : null;
          return (
            <ChartFrame
              head={[d.column, d.m.label, ...(share ? [t('Share', 'Μερίδιο')] : [])]} rows={all.map((x) => [x.name, formatValue(x.value, d.m.format), ...(share ? [share(x.value)] : [])])}
              legend={<span className="hint">{month ? formatLabel(month, true) : t('All data', 'Όλα τα δεδομένα')}</span>}
              note={all.length > TOP ? t(`Showing the ${TOP} largest of ${all.length}. All values are in the table.`, `Εμφανίζονται οι ${TOP} μεγαλύτερες από ${all.length} τιμές. Όλες είναι στον πίνακα.`) : undefined}
              chart={
                <ul className="flex flex-col gap-3.5 pb-1">{all.slice(0, TOP).map((x) => (
                  <li key={x.name}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3"><span className="min-w-0 break-words">{x.name}</span><span className="text-right tabular-nums">{formatValue(x.value, d.m.format)}{share && <span className="ml-2 inline-block min-w-12 text-muted">{share(x.value)}</span>}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${(Math.abs(x.value) / max) * 100}%`, background: x.value < 0 ? 'var(--s8)' : 'var(--s1)' }} /></div>
                  </li>
                ))}</ul>
              } />
          );
        }}
      </Loadable>
    </section>
  );
}
