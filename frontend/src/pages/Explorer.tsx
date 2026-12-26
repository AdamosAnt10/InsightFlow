import { Link } from 'react-router-dom';
import { RowsTable } from '../components/DataTable';
import { Stats } from '../components/Stats';
import { Loadable, Notice, PageHead } from '../components/ui';
import { formatCell, formatNumber, TYPE_LABEL } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE, useDataset } from '../lib/workspace';
import { api } from '../services/client';
import { t } from '../lib/i18n';

export function Explorer() {
  const { dataset } = useDataset();
  const q = useQuery((s) => api.summary(dataset.id, s), [dataset.id]);
  return (
    <>
      <PageHead icon="table" tone="violet" title="Data Explorer">{dataset.name}</PageHead>
      <Loadable query={q}>
        {(s) => (
          <div className="flex min-w-0 flex-col gap-5">
            <Stats items={[
              { label: t('Rows', 'Γραμμές'), value: formatNumber(s.rows), icon: 'database' }, { label: t('Columns', 'Στήλες'), value: formatNumber(s.columns), icon: 'table', tone: 'violet' },
              { label: t('Missing values', 'Κενές τιμές'), value: formatNumber(s.missing_total), icon: 'search', tone: 'orange' }, { label: t('Duplicate rows', 'Διπλές γραμμές'), value: formatNumber(s.duplicate_rows), icon: 'file', tone: 'green' },
            ]} />
            {(s.missing_total > 0 || s.duplicate_rows > 0) && <Notice>{t('This dataset has missing values or duplicate rows.', 'Το dataset έχει κενά ή διπλές γραμμές.')} <Link to="/cleaning">{t('Clean it', 'Καθάρισέ το')}</Link></Notice>}
            <section className="card">
              <h2>{t('Columns and statistics', 'Στήλες και στατιστικά')}</h2>
              <div className="table-wrap" tabIndex={0} role="region" aria-label={t('Column statistics', 'Στατιστικά στηλών')}>
                <table>
                  <thead><tr><th>{t('Column', 'Στήλη')}</th><th>{t('Type', 'Τύπος')}</th>{[t('Missing', 'Κενά'), t('Unique', 'Μοναδικές'), t('Average', 'Μέσος όρος'), t('Median', 'Διάμεσος'), t('Std. deviation', 'Τυπ. απόκλιση'), t('Minimum', 'Ελάχιστο'), t('Maximum', 'Μέγιστο')].map((h) => <th key={h} className="num">{h}</th>)}</tr></thead>
                  <tbody>{s.column_stats.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td><td>{TYPE_LABEL[c.type]}</td>
                      {[c.missing, c.unique, c.mean, c.median, c.std].map((v, i) => <td key={i} className="num">{formatNumber(v)}</td>)}
                      <td className="num">{formatCell(c.min, c.type)}</td><td className="num">{formatCell(c.max, c.type)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </Loadable>
      <section className="card"><h2>{t('Preview', 'Προεπισκόπηση')}</h2><RowsTable dataset={dataset} scope={EMPTY_SCOPE} /></section>
    </>
  );
}
