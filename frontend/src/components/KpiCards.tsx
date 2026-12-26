import { api } from '../services/client';
import type { Dataset, Scope } from '../services/types';
import { formatSignedPercent, formatValue } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { Stats } from './Stats';
import { t } from '../lib/i18n';
import { Loadable } from './ui';

export function KpiCards({ dataset, scope }: { dataset: Dataset; scope: Scope }) {
  const q = useQuery((s) => api.kpis(dataset.id, scope, s), [dataset.id, dataset.config, scope]);
  return (
    <Loadable query={q} height={110}>
      {(kpis) => (kpis.length ? (
        <Stats items={kpis.map((k) => ({
          label: k.label, value: formatValue(k.value, k.format), icon: k.format === 'percent' ? 'pie' : 'bars',
          // Χωρίς πράσινο ή κόκκινο: η εφαρμογή δεν ξέρει αν η αύξηση είναι καλή (έσοδα) ή κακή (κόστος).
          note: k.change_pct === null ? undefined : `${k.change_pct > 0 ? '▲' : k.change_pct < 0 ? '▼' : '='} ${formatSignedPercent(k.change_pct)} ${t('from the previous period', 'από την προηγούμενη περίοδο')}`,
        }))} />
      ) : <p className="empty">{t('No KPIs have been set. Add them in Settings.', 'Δεν έχουν οριστεί KPI. Πρόσθεσέ τα από τις ρυθμίσεις.')}</p>)}
    </Loadable>
  );
}
