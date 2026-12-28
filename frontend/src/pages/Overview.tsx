import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AiCard } from '../components/AiCard';
import { Wave } from '../components/Art';
import { HistogramPanel } from '../components/AnalyticsCharts';
import { HomeCards, HomeEditor } from '../components/HomeCards';
import { BreakdownCard, TrendCard } from '../components/HomeCharts';
import { Icon, IconTile } from '../components/Icon';
import { EmptyState } from '../components/Shell';
import { EditButton, Notice } from '../components/ui';
import { useAuth } from '../lib/auth';
import { formatAgo, formatLabel, formatNumber } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { homeMonths, mainMeasure } from '../lib/home';
import { EMPTY_SCOPE, useWorkspace } from '../lib/workspace';
import type { Dataset } from '../services/types';
import { t } from '../lib/i18n';

/** Το περιεχόμενο που προσαρμόζεται στο αρχείο: με συνεχόμενους μήνες δείχνει τον τελευταίο, αλλιώς όλα τα δεδομένα. */
function DatasetOverview({ dataset }: { dataset: Dataset }) {
  const date = dataset.config.date_column;
  const q = useQuery((s) => homeMonths(dataset, s), [dataset.id, date], !!date);
  const [chosen, setChosen] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const months = q.data?.months ?? [];
  const month = chosen ?? (q.data?.regular ? months[0] : '');
  const hasCategory = dataset.columns.some((c) => c.type === 'category');
  const hasNumber = dataset.columns.some((c) => c.type === 'number');
  // Χωρίς αριθμητικό KPI το κύριο νούμερο είναι ήδη το πλήθος γραμμών, οπότε η δεύτερη κάρτα θέλει άλλη κατηγορία.
  const counts = mainMeasure(dataset).agg === 'count';
  const pair = hasCategory && (!counts || dataset.columns.filter((c) => c.type === 'category').length > 1);
  if (date && q.data === null && !q.error) return <div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div>;
  return (
    <>
      <section className="flex flex-wrap items-center justify-between gap-3" aria-label={t('Dataset shown', 'Dataset που φαίνεται')}>
        <div className="min-w-0"><h2 className="text-[1.25rem]/snug break-words">{dataset.name}</h2><p className="hint">{t(`${formatNumber(dataset.rows)} rows in total`, `${formatNumber(dataset.rows)} γραμμές συνολικά`)}</p></div>
        <div className="flex flex-wrap items-center gap-2.5">
          {months.length > 0 && (
            <select aria-label={t('Period of the cards', 'Περίοδος των καρτών')} value={month} onChange={(e) => setChosen(e.target.value)}>
              <option value="">{t('All data', 'Όλα τα δεδομένα')}</option>{months.slice(0, 36).map((m) => <option key={m} value={m}>{formatLabel(m, true)}</option>)}
            </select>
          )}
          <EditButton open={editing} controls="home-editor" onClick={() => setEditing(!editing)} />
        </div>
      </section>
      {editing && <HomeEditor dataset={dataset} close={() => setEditing(false)} />}
      <HomeCards dataset={dataset} month={month} months={months} />
      <div className={`grid items-stretch gap-5 ${date && hasCategory ? 'xl:grid-cols-[3fr_2fr]' : pair ? 'xl:grid-cols-2' : ''}`}>
        {date && <TrendCard dataset={dataset} regular={!!q.data?.regular} />}
        {hasCategory && <BreakdownCard dataset={dataset} month={month} />}
        {!date && pair && <BreakdownCard dataset={dataset} month="" rows nth={1} />}
        {!hasCategory && !date && hasNumber && <HistogramPanel dataset={dataset} scope={EMPTY_SCOPE} />}
      </div>
    </>
  );
}

export function Overview() {
  const { user } = useAuth();
  const { datasets, dataset, loading, error, reload, selectDataset } = useWorkspace();
  const navigate = useNavigate();
  const recent = [...datasets].sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <>
      <Wave className="absolute top-0 right-0 -z-10 hidden h-56 w-3/5 md:block print:hidden" />
      <header className="pb-1">
        <h1 className="md:text-[2.3rem]/tight">{t('Welcome', 'Καλώς ήρθες')}, {user?.name}! <span aria-hidden="true">👋</span></h1>
        <p className="mt-1 text-[1.1rem]">{t('Turn your data into useful insights.', 'Μετάτρεψε τα δεδομένα σου σε χρήσιμα συμπεράσματα.')}</p>
      </header>
      {error && <Notice kind="error" onRetry={reload}>{error}</Notice>}
      {!error && !loading && !dataset && <EmptyState />}
      {dataset && <DatasetOverview key={dataset.id} dataset={dataset} />}
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {dataset && (
          <section className="card">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2.5"><Icon name="database" className="size-6 text-accent-ink" />{t('Recent datasets', 'Πρόσφατα datasets')}</h2>
              <Link className="more" to="/datasets">{t('View all', 'Προβολή όλων')}<Icon name="arrow" className="size-4" /></Link>
            </div>
            <ul className="flex flex-col divide-y divide-line">{recent.slice(0, 4).map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 last:pb-0">
                <IconTile name="file" tone="green" small />
                <div className="min-w-0 flex-1 basis-36"><p className="font-medium break-words">{d.name}</p><p className="hint">{d.parent_id === null ? t('Uploaded', 'Ανέβηκε') : t('Cleaned', 'Καθαρίστηκε')} {formatAgo(d.created_at)}</p></div>
                <span className="text-[.9rem] text-muted">{formatNumber(d.rows)} {t('rows', 'γραμμές')} · {d.columns.length} {t('columns', 'στήλες')}</span>
                <button type="button" className="btn btn-small self-center font-medium text-accent-ink" aria-label={t(`View ${d.name}`, `Προβολή ${d.name}`)} onClick={() => { selectDataset(String(d.id)); navigate('/explorer'); }}>{t('View', 'Προβολή')}</button>
              </li>
            ))}</ul>
          </section>
        )}
        <AiCard key={dataset?.id ?? 'none'} dataset={dataset} />
      </div>
    </>
  );
}
