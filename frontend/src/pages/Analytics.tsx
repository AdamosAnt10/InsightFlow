import { CorrelationPanel, HistogramPanel, ScatterPanel } from '../components/AnalyticsCharts';
import { ChartPanel } from '../components/ChartPanel';
import { KpiCards } from '../components/KpiCards';
import { RowsTable } from '../components/DataTable';
import { PageHead } from '../components/ui';
import { useDataset } from '../lib/workspace';
import { t } from '../lib/i18n';

export function Analytics() {
  const { dataset, scope } = useDataset();
  const category = dataset.columns.find((c) => c.type === 'category')?.name;
  const numbers = dataset.columns.filter((c) => c.type === 'number').length;
  const date = dataset.config.date_column ?? dataset.columns.find((c) => c.type === 'date')?.name;
  return (
    <>
      <PageHead icon="bars" title="Analytics">{dataset.name}</PageHead>
      <KpiCards dataset={dataset} scope={scope} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] items-start gap-5">
        {date && <ChartPanel dataset={dataset} scope={scope} initialX={date} />}
        {category && <ChartPanel dataset={dataset} scope={scope} initialX={category} />}
        {numbers > 0 && <HistogramPanel dataset={dataset} scope={scope} />}
        {numbers > 1 && <ScatterPanel dataset={dataset} scope={scope} />}
      </div>
      {!date && !category && <p className="empty">{t('Charts need a date or category column.', 'Τα γραφήματα χρειάζονται μία στήλη ημερομηνίας ή κατηγορίας.')}</p>}
      {numbers > 1 && <CorrelationPanel dataset={dataset} />}
      <section className="card"><h2>{t('Data', 'Δεδομένα')}</h2><RowsTable key={JSON.stringify(scope)} dataset={dataset} scope={scope} /></section>
    </>
  );
}
