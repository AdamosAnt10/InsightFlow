import { useState } from 'react';
import { api } from '../services/client';
import type { Agg, Dataset, Interval, Scope } from '../services/types';
import { AGG_LABEL, measureLabel } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { PieView } from './AnalyticsCharts';
import { DataChart } from './Charts';
import { t } from '../lib/i18n';
import { asOptions, Loadable, Select } from './ui';

export const AGG_OPTIONS = (Object.keys(AGG_LABEL) as Agg[]).map((value) => ({ value, label: AGG_LABEL[value] }));
export const INTERVAL_OPTIONS = [{ value: 'day', label: t('Day', 'Ημέρα') }, { value: 'month', label: t('Month', 'Μήνας') }];

export function ChartPanel({ dataset, scope, initialX }: { dataset: Dataset; scope: Scope; initialX: string }) {
  const numbers = dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const axes = dataset.columns.filter((c) => c.type !== 'number').map((c) => c.name);
  const categories = dataset.columns.filter((c) => c.type === 'category').map((c) => c.name);
  const preferred = dataset.config.kpis.find((k) => k.column && k.agg !== 'count' && numbers.includes(k.column));

  const [x, setX] = useState(initialX);
  const [y, setY] = useState(preferred?.column ?? numbers[0] ?? '');
  const [agg, setAgg] = useState<Agg>(preferred?.agg ?? (numbers.length ? 'sum' : 'count'));
  const [interval, setInterval] = useState<Interval>('month');
  const [group, setGroup] = useState('');
  const [shape, setShape] = useState('bar');

  const isDate = dataset.columns.find((c) => c.name === x)?.type === 'date';
  // Η πίτα δείχνει μερίδια ενός συνόλου, άρα δεν έχει νόημα για μέσους όρους ή χρόνο.
  const canPie = !isDate && agg !== 'avg';
  const pie = canPie && shape === 'pie';
  const groupBy = !pie && group && group !== x ? group : undefined;
  const measureY = agg === 'count' ? undefined : y;
  const q = useQuery(async (s) => ({
    data: await api.chart(dataset.id, scope, { x, y: measureY, agg, interval: isDate ? interval : undefined, group_by: groupBy }, s),
    // Μαζί με τα δεδομένα, ώστε τίτλος και τιμές να αλλάζουν ταυτόχρονα.
    x, isDate, monthly: isDate && interval === 'month', measure: measureLabel(agg, measureY), groupBy, pie,
  }), [dataset.id, scope, x, measureY, agg, interval, isDate, groupBy, pie]);

  const shown = q.data ?? { x, measure: measureLabel(agg, measureY), groupBy };
  return (
    <section className="card">
      <h2>{shown.measure} {t('by', 'ανά')} {shown.x}{shown.groupBy ? ` ${t('and', 'και')} ${shown.groupBy}` : ''}</h2>
      <div className="filter-row print:hidden">
        <Select label={t('By', 'Ανά')} value={x} onChange={setX} options={asOptions(axes)} />
        <Select label={t('Calculation', 'Υπολογισμός')} value={agg} onChange={(v) => setAgg(v as Agg)} options={numbers.length ? AGG_OPTIONS : AGG_OPTIONS.filter((o) => o.value === 'count')} />
        {agg !== 'count' && <Select label={t('Column', 'Στήλη')} value={y} onChange={setY} options={asOptions(numbers)} />}
        {isDate && <Select label={t('Interval', 'Διάστημα')} value={interval} onChange={(v) => setInterval(v as Interval)} options={INTERVAL_OPTIONS} />}
        {canPie && <Select label={t('Chart type', 'Μορφή')} value={shape} onChange={setShape} options={[{ value: 'bar', label: t('Bars', 'Στήλες') }, { value: 'pie', label: t('Pie', 'Πίτα') }]} />}
        {!pie && categories.some((c) => c !== x) && (
          <Select label={t('Compare by', 'Σύγκριση ανά')} value={groupBy ?? ''} onChange={setGroup} options={[{ value: '', label: t('None', 'Καμία') }, ...asOptions(categories.filter((c) => c !== x))]} />
        )}
      </div>
      <Loadable query={q} height={300}>
        {(d) => (d.pie ? <PieView data={d.data} measure={d.measure} xLabel={d.x} /> : <DataChart key={d.groupBy ?? ''} data={d.data} kind={d.isDate ? 'line' : 'bar'} measure={d.measure} xLabel={d.x} monthly={d.monthly} />)}
      </Loadable>
    </section>
  );
}
