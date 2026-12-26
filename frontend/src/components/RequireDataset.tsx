import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useWorkspace } from '../lib/workspace';
import { FilterBar } from './FilterBar';
import { EmptyState } from './Shell';
import { t } from '../lib/i18n';
import { Notice } from './ui';

export function RequireDataset({ filters, children }: { filters: boolean; children?: ReactNode }) {
  const { dataset, loading, error, reload } = useWorkspace();
  if (error) return <Notice kind="error" onRetry={reload}>{error}</Notice>;
  if (!dataset) {
    return loading ? <div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div>
      : <EmptyState />;
  }
  // Το key μηδενίζει τις επιλογές στηλών όταν αλλάζει το dataset.
  return <div className="flex min-w-0 flex-col gap-5 [&>header]:-order-1" key={dataset.id}>{filters && <FilterBar />}{children ?? <Outlet />}</div>;
}
