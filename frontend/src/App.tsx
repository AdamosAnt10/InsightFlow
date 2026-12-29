import { HashRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { RequireDataset } from './components/RequireDataset';
import { Layout } from './components/Shell';
import { AuthProvider, useAuth } from './lib/auth';
import { WorkspaceProvider } from './lib/workspace';
import { Analysis } from './pages/Analysis';
import { Assistant } from './pages/Assistant';
import { Analytics } from './pages/Analytics';
import { Cleaning } from './pages/Cleaning';
import { Compare } from './pages/Compare';
import { Datasets } from './pages/Datasets';
import { Explorer } from './pages/Explorer';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';
import { t } from './lib/i18n';
import { Upload } from './pages/Upload';

function Screens() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div>;
  if (!user) return <Login />;
  return (
    <WorkspaceProvider key={user.id}>
      <Routes>
        <Route element={<Layout />}>
          <Route element={<div className="flex min-w-0 flex-col gap-5"><Outlet /></div>}>
            <Route path="overview" element={<Overview />} />
            <Route path="datasets" element={<Datasets />} />
            <Route path="upload" element={<Upload />} />
            <Route path="compare" element={<Compare />} />
            <Route path="reports" element={<Reports />} />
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
          </Route>
          <Route path="*" element={<Navigate to="/overview" replace />} />
        </Route>
      </Routes>
    </WorkspaceProvider>
  );
}

export const App = () => <HashRouter><AuthProvider><Screens /></AuthProvider></HashRouter>;
