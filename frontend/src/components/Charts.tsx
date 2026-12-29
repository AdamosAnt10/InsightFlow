import { useRef, useState, type ReactNode } from 'react';
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { ChartData, Forecast, ValueFormat } from '../services/types';
import { t } from '../lib/i18n';
import { formatLabel, formatNumber, formatTick, formatValue } from '../lib/format';

const MAX_SERIES = 8;
const MAX_BARS = 20;
export const axis = { tick: { fill: 'var(--ink-2)', fontSize: 12 }, stroke: 'var(--axis)', tickLine: false } as const;
export const margin = { top: 8, right: 16, bottom: 4, left: 4 };

interface Entry { name: string; color: string; value: string }
export function Tip({ title, entries }: { title: string; entries: Entry[] }) {
  return (
    <div className="max-w-64 rounded-lg border border-edge bg-surface px-3 py-2 text-[.86rem] shadow-lg sm:max-w-96">
      <div className="text-muted">{title}</div>
      {entries.map((e) => (
        <div className="flex items-center gap-2" key={e.name}><i className="h-[3px] w-3 shrink-0 rounded-sm" style={{ background: e.color }} /><b>{e.value}</b><span className="min-w-0 wrap-anywhere text-muted">{e.name}</span></div>
      ))}
    </div>
  );
}

export const Legend = ({ items, line }: { items: { name: string; color: string }[]; line?: boolean }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[.86rem] text-muted">{items.map((i) => <li key={i.name} className="flex min-w-0 items-center gap-1.5"><i className={line ? 'h-[3px] w-4 shrink-0 rounded-sm' : 'size-2.5 shrink-0 rounded-[3px]'} style={{ background: i.color }} /><span className="min-w-0 wrap-anywhere">{i.name}</span></li>)}</ul>
);

/** Κάθε γράφημα έχει και μορφή πίνακα με όλες τις τιμές. */
export function ChartFrame({ chart, head, rows, legend, note }: {
  chart: ReactNode; head: string[]; rows: string[][]; legend?: ReactNode; note?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure>
      <div className="mb-2 flex items-start gap-3">
        {!asTable && legend}
        <button type="button" className="btn btn-small ml-auto print:hidden" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>{asTable ? t('Chart', 'Γράφημα') : t('Table', 'Πίνακας')}</button>
      </div>
      {asTable ? (
        <div className="table-wrap" tabIndex={0} role="region" aria-label={t('Chart values', 'Τιμές γραφήματος')}>
          <table>
            <thead><tr>{head.map((h, i) => <th key={i} className={i ? 'num' : undefined}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'num' : undefined}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : chart}
      {note && !asTable && <p className="hint">{note}</p>}
    </figure>
  );
}

/** Κάθε σειρά κρατά το χρώμα της όταν τα φίλτρα αλλάζουν το ποιες σειρές φαίνονται. */
function useSeriesColors(names: string[]) {
  const slots = useRef(new Map<string, number>());
  const shown = new Set(names);
  const taken = new Set(names.map((n) => slots.current.get(n)).filter((s) => s !== undefined));
  for (const n of names) {
    if (slots.current.has(n)) continue;
    // Προτίμησε θέση που δεν έχει δοθεί ποτέ, αλλιώς μια που δεν φαίνεται τώρα.
    const ever = new Set(slots.current.values());
    const all = Array.from({ length: MAX_SERIES }, (_, i) => i);
    const slot = all.find((i) => !ever.has(i)) ?? all.find((i) => !taken.has(i)) ?? 0;
    for (const [k, v] of slots.current) if (v === slot && !shown.has(k)) slots.current.delete(k);
    slots.current.set(n, slot);
    taken.add(slot);
  }
  return (n: string) => `var(--s${(slots.current.get(n) ?? 0) + 1})`;
}

const weight = (values: (number | null)[]) => values.reduce<number>((a, v) => a + Math.abs(v ?? 0), 0);

export function DataChart({ data, kind, measure, xLabel, monthly, format = 'number', labelOf = (l) => formatLabel(l, monthly) }: {
  data: ChartData; kind: 'line' | 'bar'; measure: string; xLabel: string; monthly?: boolean; format?: ValueFormat; labelOf?: (label: string) => string;
}) {
  const show = (v: number | null | undefined) => formatValue(v ?? null, format);
  const tick = (v: number) => (format === 'percent' ? show(v) : formatTick(v));
  const single = data.series.length === 1;
  const kept = data.series.length > MAX_SERIES
    ? new Set([...data.series].sort((a, b) => weight(b.values) - weight(a.values)).slice(0, MAX_SERIES).map((s) => s.name)) : null;
  const series = data.series.filter((s) => !kept || kept.has(s.name));
  const colorOf = useSeriesColors(series.map((s) => s.name));
  const nameOf = (n: string) => (single ? measure : n);

  if (!data.labels.length || !series.length) return <p className="empty">{t('No data for these filters.', 'Δεν υπάρχουν δεδομένα για αυτά τα φίλτρα.')}</p>;

  // Κλειδιά s0, s1… γιατί τα ονόματα των στηλών μπορεί να έχουν τελείες ή αγκύλες.
  let points: Record<string, string | number | null>[] = data.labels.map((label, i) => ({
    label, ...Object.fromEntries(series.map((s, j) => [`s${j}`, s.values[i] ?? null])),
  }));
  const isBar = kind === 'bar';
  if (isBar) {
    const size = (p: (typeof points)[number]) => series.reduce((a, _, j) => a + Number(p[`s${j}`] ?? 0), 0);
    points = [...points].sort((a, b) => size(b) - size(a)).slice(0, MAX_BARS);
  }
  // Μια τιμή ανάμεσα σε κενά δεν σχηματίζει γραμμή, οπότε φαίνεται ως κουκκίδα.
  const valueAt = (j: number, i: number) => points[i]?.[`s${j}`] ?? null;
  const isLonely = (j: number, i: number) => valueAt(j, i) !== null && valueAt(j, i - 1) === null && valueAt(j, i + 1) === null;
  const lonely = (j: number) => points.some((_, i) => isLonely(j, i));
  const notes = [
    kept && t(`Showing the ${MAX_SERIES} largest of ${data.series.length} series.`, `Εμφανίζονται οι ${MAX_SERIES} μεγαλύτερες από ${data.series.length} σειρές.`),
    isBar && data.labels.length > MAX_BARS && t(`Showing the ${MAX_BARS} largest of ${data.labels.length} categories.`, `Εμφανίζονται οι ${MAX_BARS} μεγαλύτερες από ${data.labels.length} κατηγορίες.`),
  ].filter(Boolean);
  const items = series.map((s) => ({ name: nameOf(s.name), color: colorOf(s.name) }));

  const tooltip = (
    <Tooltip
      cursor={isBar ? { fill: 'var(--hover)' } : { stroke: 'var(--axis)', strokeWidth: 1 }}
      isAnimationActive={false}
      content={({ active, payload, label }) => (active && payload?.length ? (
        <Tip title={labelOf(String(label))} entries={series.map((s, j) => ({
          name: nameOf(s.name), color: colorOf(s.name), value: show(payload[0].payload[`s${j}`] as number | null),
        }))} />
      ) : null)}
    />
  );

  return (
    <ChartFrame
      legend={single ? undefined : <Legend items={items} line={!isBar} />}
      note={notes.length ? `${notes.join(' ')} ${t('All values are in the table.', 'Όλες οι τιμές είναι στον πίνακα.')}` : undefined}
      head={[xLabel, ...data.series.map((s) => nameOf(s.name))]}
      rows={data.labels.map((l, i) => [labelOf(l), ...data.series.map((s) => show(s.values[i]))])}
      chart={isBar ? (
        <ResponsiveContainer width="100%" height={Math.max(160, points.length * (series.length * 16 + 18) + 40)}>
          <BarChart data={points} layout="vertical" margin={margin} barGap={2}>
            <CartesianGrid horizontal={false} stroke="var(--grid)" />
            <XAxis type="number" tickFormatter={tick} {...axis} axisLine={false} />
            <YAxis type="category" dataKey="label" width={120} interval={0} {...axis} tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)} />
            {tooltip}
            {series.map((s, j) => <Bar key={s.name} dataKey={`s${j}`} fill={colorOf(s.name)} radius={[0, 4, 4, 0]} maxBarSize={single ? 20 : 14} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={points} margin={margin}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="label" tickFormatter={labelOf} minTickGap={36} {...axis} />
            <YAxis tickFormatter={tick} width={64} {...axis} axisLine={false} />
            {tooltip}
            {series.map((s, j) => (
              <Line key={s.name} dataKey={`s${j}`} stroke={colorOf(s.name)} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" type="linear"
                dot={lonely(j) ? (p: { index: number; cx?: number; cy?: number }) => (isLonely(j, p.index) ? <circle key={p.index} cx={p.cx} cy={p.cy} r={4} fill={colorOf(s.name)} /> : <g key={p.index} />) : false} activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    />
  );
}

/** Σημεία για το γράφημα πρόβλεψης. line και shade ξεκινούν από την τελευταία πραγματική τιμή, ώστε οι δύο γραμμές να ενώνονται. */
export function forecastPoints(data: Pick<Forecast, 'labels' | 'actual' | 'predicted' | 'lower' | 'upper'>) {
  const first = data.predicted.findIndex((v) => v != null);
  return data.labels.map((label, i) => {
    const lo = data.lower[i] ?? null; const hi = data.upper[i] ?? null;
    const actual = data.actual[i] ?? null; const predicted = data.predicted[i] ?? null;
    const band = lo !== null && hi !== null ? [lo, hi] : null;
    const joint = i === first - 1 && actual !== null;
    return { label, actual, predicted, band, line: joint ? actual : predicted, shade: joint ? [actual, actual] : band };
  });
}

export function ForecastChart({ data, monthly }: { data: Forecast; monthly: boolean }) {
  const points = forecastPoints(data);
  const items = [{ name: t('Actual values', 'Πραγματικές τιμές'), color: 'var(--s1)' }, { name: t('Forecast (range shaded)', 'Πρόβλεψη (με σκίαση το εύρος)'), color: 'var(--s2)' }];
  return (
    <ChartFrame
      legend={<Legend items={items} line />}
      head={[monthly ? t('Month', 'Μήνας') : t('Day', 'Ημέρα'), t('Actual', 'Πραγματική'), t('Forecast', 'Πρόβλεψη'), t('Lower limit', 'Κάτω όριο'), t('Upper limit', 'Άνω όριο')]}
      rows={data.labels.map((l, i) => [formatLabel(l, monthly), ...[data.actual, data.predicted, data.lower, data.upper].map((v) => formatNumber(v[i]))])}
      chart={
        <ResponsiveContainer width="100%" height={320}>
          <ComposedChart data={points} margin={margin}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="label" tickFormatter={(v: string) => formatLabel(v, monthly)} minTickGap={36} {...axis} />
            <YAxis tickFormatter={formatTick} width={64} {...axis} axisLine={false} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: 'var(--axis)' }} content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as (typeof points)[number];
              const entries: Entry[] = [];
              if (p.actual !== null) entries.push({ name: t('Actual', 'Πραγματική'), color: 'var(--s1)', value: formatNumber(p.actual) });
              if (p.predicted !== null) entries.push({ name: t('Forecast', 'Πρόβλεψη'), color: 'var(--s2)', value: formatNumber(p.predicted) });
              if (p.band) entries.push({ name: t('Range', 'Εύρος'), color: 'var(--s2)', value: `${formatNumber(p.band[0])} ${t('to', 'έως')} ${formatNumber(p.band[1])}` });
              return <Tip title={formatLabel(String(label), monthly)} entries={entries} />;
            }} />
            <Area dataKey="shade" fill="var(--s2)" fillOpacity={0.15} stroke="none" activeDot={false} isAnimationActive={false} />
            <Line dataKey="actual" stroke="var(--s1)" strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="line" stroke="var(--s2)" strokeWidth={2} strokeDasharray="6 4" dot={false} activeDot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      }
    />
  );
}
