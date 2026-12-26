import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { FilterBar } from './components/FilterBar';
import { EmptyState, Layout } from './components/Shell';
import { Notice } from './components/ui';
import { AuthProvider, useAuth } from './lib/auth';
import { useWorkspace, WorkspaceProvider } from './lib/workspace';
import { Analysis } from './pages/Analysis';
import { Assistant } from './pages/Assistant';
import { Analytics } from './pages/Analytics';
import { Cleaning } from './pages/Cleaning';
import { Datasets } from './pages/Datasets';
import { Explorer } from './pages/Explorer';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { Upload } from './pages/Upload';

function RequireDataset({ filters }: { filters: boolean }) {
  const { dataset, loading, error, reload } = useWorkspace();
  if (error) return <Notice kind="error" onRetry={reload}>{error}</Notice>;
  if (!dataset) {
    return loading ? <div className="loading" role="status">Φόρτωση…</div>
      : <EmptyState />;
  }
  // Το key μηδενίζει τις επιλογές στηλών όταν αλλάζει το dataset.
  return <div className="flex min-w-0 flex-col gap-5 [&>header]:-order-1" key={dataset.id}>{filters && <FilterBar />}<Outlet /></div>;
}

function Screens() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="loading" role="status">Φόρτωση…</div>;
  if (!user) return <Login />;
  return (
    <WorkspaceProvider key={user.id}>
      <Routes>
        <Route element={<Layout />}>
          <Route element={<div className="flex min-w-0 flex-col gap-5"><Outlet /></div>}>
            <Route path="overview" element={<Overview />} />
            <Route path="datasets" element={<Datasets />} />
            <Route path="upload" element={<Upload />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route element={<RequireDataset filters={false} />}>
            <Route path="explorer" element={<Explorer />} />
            <Route path="cleaning" element={<Cleaning />} />
          </Route>
          <Route element={<RequireDataset filters />}>
            <Route path="analytics" element={<Analytics />} />
            <Route path="ml" element={<Analysis />} />
            <Route path="ai" element={<Assistant />} />
            <Route path="reports" element={<Reports />} />
          </Route>
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  );
}

export const App = () => <HashRouter><AuthProvider><Screens /></AuthProvider></HashRouter>;
