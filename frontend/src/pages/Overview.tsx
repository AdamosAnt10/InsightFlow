import { Link, useNavigate } from 'react-router-dom';
import { AiCard } from '../components/AiCard';
import { Wave } from '../components/Art';
import { ShareCard, TrendCard } from '../components/HomeCharts';
import { Icon, IconTile } from '../components/Icon';
import { EmptyState } from '../components/Shell';
import { Stats } from '../components/Stats';
import { Loadable, Notice } from '../components/ui';
import { useAuth } from '../lib/auth';
import { formatAgo, formatNumber } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import { t } from '../lib/i18n';

export function Overview() {
  const { user } = useAuth();
  const { datasets, dataset, loading, error, reload, selectDataset } = useWorkspace();
  const navigate = useNavigate();
  const q = useQuery((s) => api.overview(s), []);
  const recent = [...datasets].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const fresh = datasets.filter((d) => Date.now() - Date.parse(d.created_at) < 7 * 86400000);
  const cleaned = datasets.filter((d) => d.parent_id !== null);
  const added = (n: number) => (n ? t(`+${formatNumber(n)} in the last 7 days`, `+${formatNumber(n)} τις τελευταίες 7 ημέρες`) : t('None added in the last 7 days', 'Καμία προσθήκη τις τελευταίες 7 ημέρες'));

  return (
    <>
      <Wave className="absolute top-0 right-0 -z-10 hidden h-56 w-3/5 md:block print:hidden" />
      <header className="pb-2">
        <h1 className="md:text-[2.3rem]/tight">{t('Welcome', 'Καλώς ήρθες')}, {user?.name}! <span aria-hidden="true">👋</span></h1>
        <p className="mt-1 text-[1.1rem]">{t('Turn your data into useful insights.', 'Μετάτρεψε τα δεδομένα σου σε χρήσιμα συμπεράσματα.')}</p>
      </header>
      <Loadable query={q} height={130}>
        {(o) => <Stats items={[
          { label: 'Datasets', value: formatNumber(o.total_datasets), icon: 'database', tone: 'blue', note: added(fresh.length) },
          { label: t('Total rows', 'Συνολικές γραμμές'), value: formatNumber(o.total_rows), icon: 'trend', tone: 'green', note: added(fresh.reduce((a, d) => a + d.rows, 0)) },
          { label: t('Analyses', 'Αναλύσεις'), value: formatNumber(o.total_analyses), icon: 'check', tone: 'violet', note: t('Up to one per dataset each day', 'Έως μία ανά dataset κάθε ημέρα') },
          { label: t('Cleaned datasets', 'Καθαρισμένα datasets'), value: formatNumber(cleaned.length), icon: 'sparkles', tone: 'orange', note: added(cleaned.filter((d) => fresh.includes(d)).length) },
        ]} />}
      </Loadable>
      {error && <Notice kind="error" onRetry={reload}>{error}</Notice>}
      {!error && !loading && !dataset && <EmptyState />}
      {dataset && (
        <div className="grid items-stretch gap-5 xl:grid-cols-[3fr_2fr]" key={dataset.id}>
          <TrendCard dataset={dataset} /><ShareCard dataset={dataset} />
        </div>
      )}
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
