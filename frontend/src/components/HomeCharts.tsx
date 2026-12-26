import { useId, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompact, formatLabel, formatTick, formatValue } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE } from '../lib/workspace';
import { api } from '../services/client';
import type { Agg, Dataset, ValueFormat } from '../services/types';
import { PieView } from './AnalyticsCharts';
import { axis, ChartFrame, margin } from './Charts';
import { Icon } from './Icon';
import { t } from '../lib/i18n';
import { asOptions, Loadable } from './ui';

interface Measure { label: string; agg: Agg; y?: string; format: ValueFormat }
const ROWS: Measure = { label: t('Row count', 'Πλήθος γραμμών'), agg: 'count', format: 'number' };

/** Το πρώτο KPI του dataset που μετρά μια αριθμητική στήλη, αλλιώς το πλήθος γραμμών. */
function mainMeasure(d: Dataset): Measure {
  const k = d.config.kpis.find((x) => x.agg !== 'count' && d.columns.some((c) => c.name === x.column && c.type === 'number'));
  return k ? { label: k.label, agg: k.agg, y: k.column!, format: k.format } : ROWS;
}

const monthsBefore = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 7);
};

const CardHead = ({ icon, title, options, value, onChange, label }: {
  icon: 'bars' | 'pie'; title: string; label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3">
    <h2 className="flex min-w-0 items-center gap-2.5 break-words"><Icon name={icon} className="size-6 text-accent-ink" />{title}</h2>
    {options.length > 1 && <select aria-label={label} className="max-w-48" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
  </div>
);

export function TrendCard({ dataset }: { dataset: Dataset }) {
  const [months, setMonths] = useState('6');
  const gradient = useId();
  const date = dataset.config.date_column;
  const m = mainMeasure(dataset);
  const q = useQuery(async (s) => {
    const get = (interval: 'month' | 'day') => api.chart(dataset.id, EMPTY_SCOPE, { x: date!, y: m.y, agg: m.agg, interval }, s);
    const monthly = await get('month');
    // Με έναν ή δύο μήνες δεν φαίνεται τάση, οπότε δείχνουμε ημέρες.
    return monthly.labels.length > 2 ? { data: monthly, monthly: true } : { data: await get('day'), monthly: false };
  }, [dataset.id, dataset.config], !!date);
  const monthly = q.data?.monthly ?? true;
  return (
    <section className="card">
      <CardHead icon="bars" title={`${t('Trend', 'Τάση')}: ${m.label}`} label={t('Trend period', 'Περίοδος τάσης')} value={months} onChange={setMonths}
        options={monthly && date ? [{ value: '6', label: t('Last 6 months', 'Τελευταίοι 6 μήνες') }, { value: '12', label: t('Last 12 months', 'Τελευταίοι 12 μήνες') }, { value: '', label: t('All months', 'Όλοι οι μήνες') }] : []} />
      {!date && <p className="empty">{t('The dataset has no date column, so there is no trend to show.', 'Το dataset δεν έχει στήλη ημερομηνίας, οπότε δεν υπάρχει τάση για εμφάνιση.')}</p>}
      <Loadable query={q} height={290}>
        {({ data }) => {
          const last = data.labels[data.labels.length - 1];
          const from = monthly && months && last ? monthsBefore(last.slice(0, 7), Number(months) - 1) : '';
          const points = data.labels.map((label, i) => ({ label, value: data.series[0]?.values[i] ?? null })).filter((p) => p.label >= from);
          if (!points.length) return <p className="empty">{t('There is no data with a date.', 'Δεν υπάρχουν δεδομένα με ημερομηνία.')}</p>;
          return (
            <ChartFrame head={[monthly ? t('Month', 'Μήνας') : t('Day', 'Ημέρα'), m.label]} rows={points.map((p) => [formatLabel(p.label, monthly), formatValue(p.value, m.format)])}
              legend={<span className="hint">{monthly ? t('By month', 'Ανά μήνα') : t('By day', 'Ανά ημέρα')}</span>}
              chart={
                <ResponsiveContainer width="100%" height={270}>
                  <AreaChart data={points} margin={{ ...margin, right: 24 }}>
                    <defs><linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--s1)" stopOpacity={0.35} /><stop offset="1" stopColor="var(--s1)" stopOpacity={0.03} /></linearGradient></defs>
                    <CartesianGrid stroke="var(--grid)" />
                    <XAxis dataKey="label" tickFormatter={(v: string) => formatLabel(v, monthly)} minTickGap={24} {...axis} />
                    <YAxis tickFormatter={(v: number) => (m.format === 'percent' ? formatValue(v, 'percent') : formatTick(v))} width={64} {...axis} axisLine={false} />
                    <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--axis)' }} content={({ active, payload }) => {
                      const p = active && (payload?.[0]?.payload as (typeof points)[number] | undefined);
                      return p ? <div className="rounded-lg bg-nav px-3 py-2 text-[.88rem] text-white shadow-lg">{formatLabel(p.label, monthly)}: <b>{formatValue(p.value, m.format)}</b></div> : null;
                    }} />
                    <Area dataKey="value" type="monotone" stroke="var(--s1)" strokeWidth={2.5} fill={`url(#${gradient})`} isAnimationActive={false}
                      dot={points.length <= 14 ? { r: 4.5, fill: 'var(--s1)', fillOpacity: 1, stroke: 'var(--surface)', strokeWidth: 1.5 } : false} activeDot={{ r: 6, stroke: 'var(--surface)', strokeWidth: 2 }} />
                  </AreaChart>
                </ResponsiveContainer>
              } />
          );
        }}
      </Loadable>
    </section>
  );
}

export function ShareCard({ dataset }: { dataset: Dataset }) {
  const categories = dataset.columns.filter((c) => c.type === 'category').map((c) => c.name);
  const [chosen, setChosen] = useState('');
  const main = mainMeasure(dataset);
  // Οι μέσοι όροι δεν αθροίζονται σε σύνολο, άρα τα μερίδια βγαίνουν από το πλήθος γραμμών.
  const m = main.agg === 'avg' ? ROWS : main;
  const q = useQuery(async (s) => {
    let column = chosen;
    if (!column) {
      // Προτίμησε στήλη με λίγες τιμές: ονόματα ή κωδικοί δεν δίνουν χρήσιμα μερίδια.
      const sizes = await Promise.all(categories.slice(0, 5).map((c) => api.columnValues(dataset.id, c, s).then((v) => v.length)));
      const good = sizes.findIndex((n) => n >= 2 && n <= 12);
      column = categories[good < 0 ? 0 : good];
    }
    return { column, data: await api.chart(dataset.id, EMPTY_SCOPE, { x: column, y: m.y, agg: m.agg }, s) };
  }, [dataset.id, dataset.config, chosen], categories.length > 0);
  const column = chosen || q.data?.column || '';
  return (
    <section className="card">
      <CardHead icon="pie" title={column ? `${m.label} ${t('by', 'ανά')} ${column}` : t('Share by category', 'Μερίδια ανά κατηγορία')} label={t('Category column', 'Στήλη κατηγορίας')} value={column} onChange={setChosen} options={asOptions(categories)} />
      {!categories.length && <p className="empty">{t('The dataset has no category column, so there are no shares to show.', 'Το dataset δεν έχει στήλη κατηγορίας, οπότε δεν υπάρχουν μερίδια για εμφάνιση.')}</p>}
      <Loadable query={q} height={290}>
        {(d) => <PieView data={d.data} measure={m.label} xLabel={d.column} format={m.format} center={(total) => formatCompact(total, m.format)} />}
      </Loadable>
    </section>
  );
}
