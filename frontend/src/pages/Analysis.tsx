import { useState } from 'react';
import { api } from '../services/client';
import type { Agg, Interval } from '../services/types';
import { ForecastChart } from '../components/Charts';
import { AGG_OPTIONS, INTERVAL_OPTIONS } from '../components/ChartPanel';
import { EstimateTab } from '../components/EstimateTab';
import { Table } from '../components/DataTable';
import { asOptions, Loadable, Notice, PageHead, Select } from '../components/ui';
import { formatNumber, measureLabel, numericColumns } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useDataset } from '../lib/workspace';
import { t } from '../lib/i18n';

const LIMIT = 20;
const useNumbers = () => numericColumns(useDataset().dataset);

function ForecastTab() {
  const { dataset, scope } = useDataset();
  const numbers = useNumbers();
  const [y, setY] = useState(numbers[0] ?? '');
  const [agg, setAgg] = useState<Agg>(numbers.length ? 'sum' : 'count');
  const [interval, setInterval] = useState<Interval>('month');
  const [periods, setPeriods] = useState(3);
  const measureY = agg === 'count' ? undefined : y;
  const enabled = !!dataset.config.date_column;
  const q = useQuery(async (s) => ({
    data: await api.forecast(dataset.id, scope, { y: measureY, agg, interval, periods }, s), monthly: interval === 'month', measure: measureLabel(agg, measureY),
  }), [dataset.id, scope, measureY, agg, interval, periods], enabled);
  if (!enabled) return <Notice>{t('Forecasts need a date column. Set it in the KPI settings. Without dates, try “Value estimate”.', 'Οι προβλέψεις χρειάζονται στήλη ημερομηνίας. Όρισέ την στις ρυθμίσεις KPI. Χωρίς ημερομηνίες δοκίμασε την «Εκτίμηση τιμής».')}</Notice>;
  const steps = interval === 'month' ? [1, 3, 6, 12] : [7, 14, 30, 90];
  return (
    <section className="card">
      <h2>{t('Forecast', 'Πρόβλεψη')} · {q.data?.measure ?? measureLabel(agg, measureY)}</h2>
      <div className="filter-row">
        <Select label={t('Calculation', 'Υπολογισμός')} value={agg} onChange={(v) => setAgg(v as Agg)} options={numbers.length ? AGG_OPTIONS : AGG_OPTIONS.filter((o) => o.value === 'count')} />
        {agg !== 'count' && <Select label={t('Column', 'Στήλη')} value={y} onChange={setY} options={asOptions(numbers)} />}
        <Select label={t('Interval', 'Διάστημα')} value={interval} onChange={(v) => { setInterval(v as Interval); setPeriods(v === 'month' ? 3 : 30); }} options={INTERVAL_OPTIONS} />
        <Select label={t('Horizon', 'Ορίζοντας')} value={String(periods)} onChange={(v) => setPeriods(Number(v))}
          options={steps.map((n) => ({ value: String(n), label: `${n} ${interval === 'month' ? (n === 1 ? t('month', 'μήνας') : t('months', 'μήνες')) : t('days', 'ημέρες')}` }))} />
      </div>
      <Loadable query={q} height={340}>
        {(d) => (
          <>
            <ForecastChart data={d.data} monthly={d.monthly} />
            {d.data.metrics.mae !== null && <p className="hint">{t('Average error of the model:', 'Μέσο σφάλμα του μοντέλου:')} {formatNumber(d.data.metrics.mae)} {d.monthly ? t('per month', 'ανά μήνα') : t('per day', 'ανά ημέρα')}. {t('A forecast is an estimate, not a certain result.', 'Η πρόβλεψη είναι εκτίμηση, όχι βέβαιο αποτέλεσμα.')}</p>}
          </>
        )}
      </Loadable>
    </section>
  );
}

function AnomaliesTab() {
  const { dataset, scope } = useDataset();
  const numbers = useNumbers();
  const [column, setColumn] = useState(numbers[0] ?? '');
  const q = useQuery((s) => api.anomalies(dataset.id, scope, column, LIMIT, s), [dataset.id, scope, column], !!column);
  if (!column) return <Notice>{t('This needs at least one number column.', 'Χρειάζεται τουλάχιστον μία αριθμητική στήλη.')}</Notice>;
  return (
    <section className="card">
      <h2>{t('Unusual values', 'Ασυνήθιστες τιμές')}</h2>
      <div className="filter-row"><Select label={t('Column', 'Στήλη')} value={column} onChange={setColumn} options={asOptions(numbers)} /></div>
      <Loadable query={q}>
        {(d) => (d.items.length ? (
          <>
            <p className="hint">{t(`Rows found: ${formatNumber(d.total)}`, `Βρέθηκαν ${formatNumber(d.total)} γραμμές`)}{d.total > d.items.length ? t(`, showing the ${d.items.length} most unusual`, `, εμφανίζονται οι ${d.items.length} πιο ασυνήθιστες`) : ''}. {t('A higher score means a more unusual value, not necessarily an error.', 'Μεγαλύτερο σκορ σημαίνει πιο ασυνήθιστη τιμή, όχι απαραίτητα λάθος.')}</p>
            <Table columns={dataset.columns} rows={d.items.map((i) => i.row)} extra={{ header: t('Score', 'Σκορ'), cell: (i) => formatNumber(d.items[i].score) }} />
          </>
        ) : <p className="empty">{t('No unusual values found.', 'Δεν βρέθηκαν ασυνήθιστες τιμές.')}</p>)}
      </Loadable>
    </section>
  );
}

function SegmentsTab() {
  const { dataset, scope } = useDataset();
  const numbers = useNumbers();
  const [columns, setColumns] = useState(numbers.slice(0, 2));
  const [k, setK] = useState('');
  const q = useQuery(async (s) => ({ data: await api.segments(dataset.id, scope, columns, k ? Number(k) : undefined, s), columns }),
    [dataset.id, scope, columns, k], columns.length > 0);
  if (!numbers.length) return <Notice>{t('This needs at least one number column.', 'Χρειάζεται τουλάχιστον μία αριθμητική στήλη.')}</Notice>;
  return (
    <section className="card">
      <h2>{t('Segments with similar features', 'Ομάδες με παρόμοια χαρακτηριστικά')}</h2>
      <div className="filter-row">
        <fieldset className="checks"><legend>{t('Columns', 'Στήλες')}</legend>
          {numbers.map((n) => (
            <label key={n}><input type="checkbox" checked={columns.includes(n)} onChange={(e) => setColumns(e.target.checked ? [...columns, n] : columns.filter((c) => c !== n))} />{n}</label>
          ))}
        </fieldset>
        <Select label={t('Number of segments', 'Πλήθος ομάδων')} value={k} onChange={setK} options={[{ value: '', label: t('Automatic', 'Αυτόματα') }, ...asOptions(['2', '3', '4', '5', '6', '7', '8'])]} />
      </div>
      {!columns.length && <p className="empty">{t('Choose at least one column.', 'Διάλεξε τουλάχιστον μία στήλη.')}</p>}
      <Loadable query={q}>
        {({ data, columns: used }) => {
          const total = data.segments.reduce((a, s) => a + s.size, 0) || 1;
          return (
            <div className="table-wrap" tabIndex={0} role="region" aria-label={t('Segments', 'Ομάδες')}>
              <table>
                <thead><tr><th>{t('Segment', 'Ομάδα')}</th><th className="num">{t('Rows', 'Γραμμές')}</th><th>{t('Share', 'Μερίδιο')}</th>{used.map((c) => <th key={c} className="num">{t('Avg.', 'Μ.Ο.')} {c}</th>)}</tr></thead>
                <tbody>{data.segments.map((s, i) => (
                  <tr key={s.id}>
                    <td>{t('Segment', 'Ομάδα')} {i + 1}</td><td className="num">{formatNumber(s.size)}</td>
                    <td><span className="mr-1.5 inline-block h-2 w-22 rounded bg-line align-middle"><i className="block h-full rounded bg-series" style={{ width: `${(s.size / total) * 100}%` }} /></span> {Math.round((s.size / total) * 100)}%</td>
                    {used.map((c) => <td key={c} className="num">{formatNumber(s.averages[c])}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          );
        }}
      </Loadable>
    </section>
  );
}

const TABS = [
  { id: 'forecast', label: t('Forecasts', 'Προβλέψεις'), view: ForecastTab },
  { id: 'estimate', label: t('Value estimate', 'Εκτίμηση τιμής'), view: EstimateTab },
  { id: 'anomalies', label: t('Unusual values', 'Ασυνήθιστες τιμές'), view: AnomaliesTab },
  { id: 'segments', label: t('Segments', 'Ομάδες'), view: SegmentsTab },
];

export function Analysis() {
  const { dataset } = useDataset();
  const [tab, setTab] = useState(dataset.config.date_column ? 'forecast' : 'estimate');
  const View = TABS.find((t) => t.id === tab)!.view;
  return (
    <>
      <PageHead icon="trend" tone="green" title="Machine Learning">{t('Forecasts and patterns from your data.', 'Προβλέψεις και μοτίβα από τα δεδομένα σου.')}</PageHead>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Type of analysis', 'Είδος ανάλυσης')}>
        {TABS.map((t) => <button key={t.id} type="button" aria-pressed={t.id === tab} className="min-h-9.5 rounded-lg border border-transparent px-4 hover:bg-hover aria-pressed:border-accent aria-pressed:bg-accent-wash aria-pressed:font-semibold" onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <View />
    </>
  );
}
