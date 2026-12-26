import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber, formatTick, formatValue, numericColumns } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { api } from '../services/client';
import type { ChartData, Dataset, Scope, ValueFormat } from '../services/types';
import { axis, ChartFrame, margin, Tip } from './Charts';
import { t } from '../lib/i18n';
import { asOptions, Loadable, Select } from './ui';

const SLICES = 5;

export function PieView({ data, measure, xLabel, format = 'number', center = formatTick }: {
  data: ChartData; measure: string; xLabel: string; format?: ValueFormat; center?: (total: number) => string;
}) {
  const all = data.labels.map((name, i) => ({ name, value: data.series[0]?.values[i] ?? 0 })).sort((a, b) => b.value - a.value);
  if (all.some((s) => s.value < 0)) return <p className="empty">{t('A pie chart cannot show negative values. Choose bars.', 'Η πίτα δεν μπορεί να δείξει αρνητικές τιμές. Διάλεξε στήλες.')}</p>;
  const total = all.reduce((a, s) => a + s.value, 0);
  if (!total) return <p className="empty">{t('No data for these filters.', 'Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα.')}</p>;
  const rest = all.slice(SLICES);
  // Τα χρώματα πάνε με αλφαβητική σειρά και όχι με κατάταξη, για να αλλάζουν λιγότερο με τα φίλτρα.
  const order = all.slice(0, SLICES).map((s) => s.name).sort();
  const slices = [
    ...all.slice(0, SLICES).filter((s) => s.value > 0).map((s) => ({ ...s, color: `var(--s${order.indexOf(s.name) + 1})` })),
    ...(rest.some((s) => s.value > 0) ? [{ name: `${t('Other', 'Λοιπά')} (${rest.length})`, value: rest.reduce((a, s) => a + s.value, 0), color: 'var(--control)' }] : []),
  ];
  const share = (v: number) => `${formatNumber(Math.round((v / total) * 1000) / 10)}%`;
  return (
    <ChartFrame
      legend={<span className="hint">{t('Share of each value in the total', 'Μερίδιο κάθε τιμής στο σύνολο')}</span>}
      head={[xLabel, measure, t('Share', 'Μερίδιο')]} rows={all.map((s) => [s.name, formatValue(s.value, format), share(s.value)])}
      chart={
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-4">
          <div className="relative size-48 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip isAnimationActive={false} wrapperStyle={{ zIndex: 1 }} content={({ active, payload }) => {
                  const s = active && (payload?.[0]?.payload as (typeof slices)[number] | undefined);
                  return s ? <Tip title={s.name} entries={[{ name: `${measure} (${share(s.value)})`, color: s.color, value: formatValue(s.value, format) }]} /> : null;
                }} />
                <Pie data={slices} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="98%" startAngle={90} endAngle={-270} stroke="var(--surface)" strokeWidth={slices.length > 1 ? 3 : 0} isAnimationActive={false}>
                  {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"><b className="text-[1.5rem]/tight font-semibold">{center(total)}</b><span className="text-[.88rem] text-muted">{t('Total', 'Σύνολο')}</span></div>
          </div>
          <ul className="flex min-w-36 flex-1 flex-col gap-2.5">{slices.map((s) => (
            <li key={s.name} className="flex items-center gap-2.5"><i className="size-3 shrink-0 rounded-full" style={{ background: s.color }} /><span className="min-w-0 flex-1 break-words">{s.name}</span><span className="tabular-nums">{share(s.value)}</span></li>
          ))}</ul>
        </div>
      }
    />
  );
}

interface Props { dataset: Dataset; scope: Scope }

export function ScatterPanel({ dataset, scope }: Props) {
  const numbers = numericColumns(dataset);
  const [x, setX] = useState(numbers[1]);
  const [y, setY] = useState(numbers[0]);
  const q = useQuery(async (s) => ({ data: await api.scatter(dataset.id, scope, x, y, s), x, y }), [dataset.id, scope, x, y]);
  return (
    <section className="card">
      <h2>{t('Relationship between two columns', 'Σχέση δύο στηλών')}</h2>
      <div className="filter-row">
        <Select label={t('Horizontal', 'Οριζόντια')} value={x} onChange={setX} options={asOptions(numbers)} />
        <Select label={t('Vertical', 'Κάθετα')} value={y} onChange={setY} options={asOptions(numbers)} />
      </div>
      <Loadable query={q} height={300}>
        {({ data, x: xn, y: yn }) => (data.points.length ? (
          <ChartFrame
            head={['#', xn, yn]} rows={data.points.map((p, i) => [String(i + 1), formatNumber(p[0]), formatNumber(p[1])])}
            legend={<span className="hint">{yn} {t('against', 'ως προς')} {xn}</span>}
            note={data.total > data.points.length ? t(`Sample of ${formatNumber(data.points.length)} out of ${formatNumber(data.total)} points.`, `Δείγμα ${formatNumber(data.points.length)} από ${formatNumber(data.total)} σημεία.`) : undefined}
            chart={
              <ResponsiveContainer width="100%" height={300}>
                <ScatterChart margin={margin}>
                  <CartesianGrid stroke="var(--grid)" />
                  <XAxis type="number" dataKey="x" name={xn} tickFormatter={formatTick} domain={['auto', 'auto']} {...axis} />
                  <YAxis type="number" dataKey="y" name={yn} tickFormatter={formatTick} width={64} domain={['auto', 'auto']} {...axis} />
                  <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--axis)' }} content={({ active, payload }) => {
                    const p = active && (payload?.[0]?.payload as { x: number; y: number } | undefined);
                    return p ? <Tip title={t('Data row', 'Γραμμή δεδομένων')} entries={[{ name: xn, color: 'var(--s1)', value: formatNumber(p.x) }, ...(xn === yn ? [] : [{ name: yn, color: 'var(--s1)', value: formatNumber(p.y) }])]} /> : null;
                  }} />
                  <Scatter data={data.points.map(([a, b]) => ({ x: a, y: b }))} fill="var(--s1)" fillOpacity={0.55} isAnimationActive={false} />
                </ScatterChart>
              </ResponsiveContainer>
            }
          />
        ) : <p className="empty">{t('No data for these filters.', 'Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα.')}</p>)}
      </Loadable>
    </section>
  );
}

export function HistogramPanel({ dataset, scope }: Props) {
  const numbers = numericColumns(dataset);
  const [column, setColumn] = useState(numbers[0]);
  const [bins, setBins] = useState('20');
  const q = useQuery(async (s) => ({ data: await api.histogram(dataset.id, scope, column, Number(bins), s), column }), [dataset.id, scope, column, bins]);
  const range = (b: { from: number; to: number }) => `${formatNumber(b.from)} ${t('to', 'έως')} ${formatNumber(b.to)}`;
  return (
    <section className="card">
      <h2>{t('Distribution of values', 'Κατανομή τιμών')}</h2>
      <div className="filter-row">
        <Select label={t('Column', 'Στήλη')} value={column} onChange={setColumn} options={asOptions(numbers)} />
        <Select label={t('Intervals', 'Διαστήματα')} value={bins} onChange={setBins} options={asOptions(['10', '20', '30', '50'])} />
      </div>
      <Loadable query={q} height={300}>
        {({ data, column: c }) => (data.bins.length ? (
          <ChartFrame
            head={[c, t('Rows', 'Γραμμές')]} rows={data.bins.map((b) => [range(b), formatNumber(b.count)])} legend={<span className="hint">{t('Rows per interval of', 'Γραμμές ανά διάστημα της')} {c}</span>}
            chart={
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={data.bins} margin={margin} barCategoryGap={1}>
                  <CartesianGrid vertical={false} stroke="var(--grid)" />
                  <XAxis dataKey="from" tickFormatter={formatTick} minTickGap={24} {...axis} />
                  <YAxis allowDecimals={false} tickFormatter={formatTick} width={64} {...axis} axisLine={false} />
                  <Tooltip isAnimationActive={false} cursor={{ fill: 'var(--hover)' }} content={({ active, payload }) => {
                    const b = active && (payload?.[0]?.payload as { from: number; to: number; count: number } | undefined);
                    return b ? <Tip title={range(b)} entries={[{ name: t('Rows', 'Γραμμές'), color: 'var(--s1)', value: formatNumber(b.count) }]} /> : null;
                  }} />
                  <Bar dataKey="count" fill="var(--s1)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            }
          />
        ) : <p className="empty">{t('No data for these filters.', 'Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα.')}</p>)}
      </Loadable>
    </section>
  );
}

export function CorrelationPanel({ dataset }: { dataset: Dataset }) {
  const q = useQuery((s) => api.correlations(dataset.id, s), [dataset.id]);
  return (
    <section className="card">
      <h2>{t('Correlations', 'Συσχετίσεις')}</h2>
      <p className="hint">{t('From -1 to 1. Near 1 (blue) the columns rise together, near -1 (red) they move in opposite directions. Calculated on the whole dataset, ignoring the filters.', 'Από -1 έως 1. Κοντά στο 1 (μπλε) οι στήλες αυξάνονται μαζί, κοντά στο -1 (κόκκινο) κινούνται αντίθετα. Υπολογίζεται σε όλο το dataset, χωρίς τα φίλτρα.')}</p>
      <Loadable query={q}>
        {(d) => (
          <div className="table-wrap" tabIndex={0} role="region" aria-label={t('Correlation table', 'Πίνακας συσχετίσεων')}>
            <table className="[&_td]:text-center [&_thead_th]:text-center">
              <thead><tr><th></th>{d.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>{d.matrix.map((row, i) => (
                <tr key={d.columns[i]}><th scope="row">{d.columns[i]}</th>
                  {row.map((v, j) => <td key={j} style={v === null ? undefined : { background: `color-mix(in srgb, var(${v < 0 ? '--s8' : '--s1'}) ${Math.round(Math.abs(v) * 50)}%, var(--surface))` }}>{formatNumber(v)}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Loadable>
    </section>
  );
}
