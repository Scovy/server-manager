/**
 * Homelab Dashboard — Application Root
 *
 * Sets up React Router with the following route structure:
 * - /login — Authentication page (no sidebar)
 * - /dashboard — Main dashboard with system metrics
 * - /containers — Docker container management
 * - /docker-resources — Docker volumes and networks management
 * - /marketplace — App marketplace (placeholder)
 * - /domains — Domain and SSL management (placeholder)
 * - /backup — Backup & Restore
 * - /security — Security: two-factor authentication management
 * - /settings — Settings index linking to existing configuration surfaces
 */

import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { LanguageProvider, EnUntilTranslated, useI18n } from './i18n/LanguageProvider';
import MainLayout from './layouts/MainLayout';
import { fetchSetupStatus } from './api/setupApi';
import Login from './pages/Login';
import CreateAccount from './pages/CreateAccount';
import Dashboard from './pages/Dashboard';
import Containers from './pages/Containers';
import DockerResources from './pages/DockerResources';
import Marketplace from './pages/Marketplace';
import Domains from './pages/Domains';
import Backup from './pages/Backup';
import Security from './pages/Security';
import Settings from './pages/Settings';
import SetupWizard from './pages/SetupWizard';
import './App.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000, // 30 seconds
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

/** Boot plates stay English until localized; mark them under a Polish page. */
function Boot({ role, children }: { role?: 'status'; children: React.ReactNode }) {
  const { lang } = useI18n();
  return (
    <div className="boot">
      <div className="boot__plate" role={role} lang={lang === 'pl' ? 'en' : undefined}>
        {children}
      </div>
    </div>
  );
}

function AppRoutes() {
  const { user, loading: authLoading } = useAuth();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['setup-status'],
    queryFn: fetchSetupStatus,
  });

  if (isLoading) {
    return (
      <Boot role="status">
        <p className="boot__wordmark">Homelab Dashboard</p>
        <p className="boot__message">Checking setup status...</p>
      </Boot>
    );
  }

  if (error) {
    return (
      <Boot>
        <h1 className="boot__title">Setup status unavailable</h1>
        <p className="boot__message" role="alert">
          {error instanceof Error ? error.message : 'Could not reach backend setup endpoint.'}
        </p>
        <button className="btn btn-primary" onClick={() => void refetch()}>
          Retry
        </button>
      </Boot>
    );
  }

  const initialized = Boolean(data?.initialized);
  const needsAdminSetup = Boolean(data?.needs_admin_setup);

  if (initialized && authLoading) {
    return (
      <Boot role="status">
        <p className="boot__wordmark">Homelab Dashboard</p>
        <p className="boot__message">Restoring session...</p>
      </Boot>
    );
  }

  return (
    <BrowserRouter>
      {!initialized ? (
        <Routes>
          <Route path="/setup" element={<EnUntilTranslated><SetupWizard onInitialized={async () => {
            await refetch();
          }} /></EnUntilTranslated>} />
          <Route path="*" element={<Navigate to="/setup" replace />} />
        </Routes>
      ) : (
        <Routes>
          {/* Auth routes — no sidebar */}
          <Route
            path="/create-account"
            element={
              user ? (
                <Navigate to="/dashboard" replace />
              ) : needsAdminSetup ? (
                <EnUntilTranslated><CreateAccount onCreated={async () => {
                  await refetch();
                }} /></EnUntilTranslated>
              ) : (
                <Navigate to="/login" replace />
              )
            }
          />
          <Route
            path="/login"
            element={
              user ? (
                <Navigate to="/dashboard" replace />
              ) : needsAdminSetup ? (
                <Navigate to="/create-account" replace />
              ) : (
                <EnUntilTranslated><Login /></EnUntilTranslated>
              )
            }
          />

          {/* App routes — authenticated + with sidebar layout */}
          <Route element={<ProtectedLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/containers" element={<Containers />} />
            <Route path="/docker-resources" element={<DockerResources />} />
            <Route path="/marketplace" element={<Marketplace />} />
            <Route path="/domains" element={<Domains />} />
            <Route path="/backup" element={<Backup />} />
            <Route path="/security" element={<Security />} />
            <Route path="/settings" element={<Settings />} />
          </Route>

          {/* Default redirect */}
          <Route
            path="*"
            element={<Navigate to={user ? '/dashboard' : needsAdminSetup ? '/create-account' : '/login'} replace />}
          />
        </Routes>
      )}
    </BrowserRouter>
  );
}

function ProtectedLayout() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const { lang } = useI18n();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '1rem' }}>
        <div className="card" lang={lang === 'pl' ? 'en' : undefined}>Restoring session...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <MainLayout />;
}
