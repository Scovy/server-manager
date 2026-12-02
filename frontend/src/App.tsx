/**
 * Root Application Component.
 *
 * Sets up:
 * - TanStack Query client for server state caching
 * - React Router with protected MainLayout and public auth/setup routes
 */

import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { LanguageProvider, useI18n } from './i18n/LanguageProvider';
import MainLayout from './layouts/MainLayout';
import { fetchSetupStatus } from './api/setupApi';
import Login from './pages/Login';
import CreateAccount from './pages/CreateAccount';
import './App.css';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Containers = lazy(() => import('./pages/Containers'));
const DockerResources = lazy(() => import('./pages/DockerResources'));
const Marketplace = lazy(() => import('./pages/Marketplace'));
const Domains = lazy(() => import('./pages/Domains'));
const Backup = lazy(() => import('./pages/Backup'));
const Security = lazy(() => import('./pages/Security'));
const Settings = lazy(() => import('./pages/Settings'));
const SetupWizard = lazy(() => import('./pages/SetupWizard'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 30_000,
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

function Boot({ role, children }: { role?: 'status'; children: React.ReactNode }) {
  return (
    <div className="boot">
      <div className="boot__plate" role={role}>
        {children}
      </div>
    </div>
  );
}

function AppRoutes() {
  const { user, loading: authLoading } = useAuth();
  const { dict } = useI18n();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['setup-status'],
    queryFn: fetchSetupStatus,
    retry: 1,
  });

  if (isLoading) {
    return (
      <Boot role="status">
        <p className="boot__wordmark">Homelab Dashboard</p>
        <p className="boot__message">{dict.bootCheckingSetup}</p>
      </Boot>
    );
  }

  if (error) {
    return (
      <Boot>
        <h1 className="boot__title">{dict.bootSetupUnavailable}</h1>
        <p className="boot__message" role="alert">
          {error instanceof Error ? error.message : dict.bootSetupUnavailable}
        </p>
        <button className="btn btn-primary" onClick={() => void refetch()}>
          {dict.commonRetry}
        </button>
      </Boot>
    );
  }

  const initialized = data?.initialized ?? false;
  const needsAdminSetup = data?.needs_admin_setup ?? false;

  if (initialized && authLoading) {
    return (
      <Boot role="status">
        <p className="boot__wordmark">Homelab Dashboard</p>
        <p className="boot__message">{dict.bootRestoringSession}</p>
      </Boot>
    );
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<div className="ops-empty" role="status">{dict.commonLoading}</div>}>
      {!initialized ? (
        <Routes>
          <Route
            path="/setup"
            element={
              <SetupWizard
                onInitialized={async () => {
                  await refetch();
                }}
              />
            }
          />
          <Route path="*" element={<Navigate to="/setup" replace />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="/setup" element={<Navigate to={needsAdminSetup ? '/create-account' : '/dashboard'} replace />} />
          <Route
            path="/create-account"
            element={
              user ? (
                <Navigate to="/dashboard" replace />
              ) : needsAdminSetup ? (
                <CreateAccount
                  onCreated={async () => {
                    await refetch();
                  }}
                />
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
                <Login />
              )
            }
          />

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

          <Route path="/" element={<Navigate to={needsAdminSetup ? '/create-account' : '/dashboard'} replace />} />
          <Route path="*" element={<Navigate to={needsAdminSetup ? '/create-account' : '/dashboard'} replace />} />
        </Routes>
      )}
      </Suspense>
    </BrowserRouter>
  );
}

function ProtectedLayout() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const { dict } = useI18n();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '1rem' }}>
        <div className="card">{dict.bootRestoringSession}</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <MainLayout />;
}
