import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { api } from '../services/client';
import type { Dataset, Scope } from '../services/types';
import { useQuery } from './useQuery';

export const EMPTY_SCOPE: Scope = { from: '', to: '', filters: [] };

interface Workspace {
  datasets: Dataset[];
  dataset: Dataset | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
  scope: Scope;
  setScope: (s: Scope) => void;
  selectDataset: (id: string) => void;
  upsert: (d: Dataset) => void;
  remove: (id: Dataset['id']) => void;
}
const Ctx = createContext<Workspace | null>(null);
export const useWorkspace = () => useContext(Ctx)!;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const list = useQuery((s) => api.datasets(s), []);
  // Τοπικές αλλαγές (ανέβασμα, μετονομασία, διαγραφή) πάνω στη λίστα του server.
  const [local, setLocal] = useState<{ base: Dataset[] | null; items: Dataset[] }>({ base: null, items: [] });
  const [selected, setSelected] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>(EMPTY_SCOPE);

  const datasets = local.base === list.data ? local.items : list.data ?? [];
  const change = useCallback((fn: (d: Dataset[]) => Dataset[]) => {
    setLocal((l) => ({ base: list.data, items: fn(l.base === list.data ? l.items : list.data ?? []) }));
  }, [list.data]);

  const dataset = datasets.find((d) => String(d.id) === selected) ?? datasets[0] ?? null;
  const value = useMemo<Workspace>(() => ({
    datasets, dataset, loading: list.loading, error: list.error, reload: list.reload, scope, setScope,
    // Κρατά πάντα την επιλογή: χωρίς αυτήν ενεργό είναι το πρώτο της λίστας, που αλλάζει όταν προστίθεται νέο.
    selectDataset: (id) => { setSelected(id); if (id !== String(dataset?.id)) setScope(EMPTY_SCOPE); },
    upsert: (d) => change((all) => (all.some((x) => x.id === d.id) ? all.map((x) => (x.id === d.id ? d : x)) : [d, ...all])),
    remove: (id) => { change((all) => all.filter((x) => x.id !== id)); if (id === dataset?.id) setScope(EMPTY_SCOPE); },
  }), [datasets, dataset, list.loading, list.error, list.reload, scope, change]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Μόνο για σελίδες κάτω από το RequireDataset. */
export function useDataset() {
  const w = useWorkspace();
  return { dataset: w.dataset!, scope: w.scope };
}
