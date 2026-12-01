import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { fetchDomainsOverview, syncDomainRoutes } from '../api/domainsApi';
import type { DomainRouteStatus, DomainSslStatus } from '../types/domains';
import './Domains.css';

function getSslBadgeClass(status: DomainSslStatus): string {
  if (status === 'active') return 'badge-success';
  if (status === 'error') return 'badge-danger';
  if (status === 'disabled') return 'badge-info';
  return 'badge-warning';
}

function formatCertCell(route: DomainRouteStatus): string {
  if (!route.cert_expiry) return 'N/A';
  const date = new Date(route.cert_expiry);
  if (Number.isNaN(date.getTime())) return route.cert_expiry;

  const days = route.cert_days_remaining;
  const suffix = typeof days === 'number' ? ` (${days} days)` : '';
  return `${date.toLocaleDateString()}${suffix}`;
}

function formatDnsCell(route: DomainRouteStatus): string {
  if (route.dns_resolves === null) return 'Not checked';
  if (!route.dns_resolves) return 'Unresolved';
  if (route.resolved_ips.length === 0) return 'Resolved';
  return `Resolved: ${route.resolved_ips.join(', ')}`;
}

export default function Domains() {
  const [liveChecks, setLiveChecks] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncError, setSyncError] = useState('');

  const {
    data,
    isLoading,
    error,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ['domains-overview', liveChecks],
    queryFn: () => fetchDomainsOverview(liveChecks),
  });

  const routes = data?.routes ?? [];
  const activeRoutes = routes.filter((route) => route.ssl_status === 'active').length;

  async function handleSyncRoutes() {
    setSyncError('');
    setSyncMessage('');
    setSyncing(true);
    try {
      const result = await syncDomainRoutes();
      setSyncMessage(result.message);
      await refetch();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to sync domain routes');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">Domains &amp; SSL</h1>
        <p className="ops-head__lede">
          Inspect base domain setup, certificate health, and marketplace routes.
        </p>
      </div>

      <div className="ops-toolbar">
        <button
          className="btn btn-secondary"
          onClick={() => setLiveChecks((value) => !value)}
          disabled={isLoading || isRefetching}
        >
          {liveChecks ? 'Disable Live Checks' : 'Enable Live Checks'}
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => void refetch()}
          disabled={isLoading || isRefetching}
        >
          {isRefetching ? 'Refreshing...' : 'Refresh'}
        </button>
        <button className="btn btn-primary" onClick={() => void handleSyncRoutes()} disabled={syncing}>
          {syncing ? 'Syncing...' : 'Sync Caddy Routes'}
        </button>
      </div>

      {error ? (
        <div className="ops-note ops-note--error" role="alert">
          {error instanceof Error ? error.message : 'Failed to load domains'}
        </div>
      ) : null}
      {syncError ? (
        <div className="ops-note ops-note--error" role="alert">
          {syncError}
        </div>
      ) : null}
      {syncMessage ? (
        <div className="ops-note ops-note--ok" role="status">
          {syncMessage}
        </div>
      ) : null}

      {isLoading ? <p className="ops-empty">Loading domain configuration...</p> : null}

      {!isLoading && data ? (
        <>
          {!data.configured ? (
            <section className="ops-section">
              <div className="ops-section__body">
                <h2 className="ops-section__title">Domain setup not initialized</h2>
                <p className="ops-section__hint">
                  Complete first-time setup to configure base domain and HTTPS. Once configured,
                  marketplace routes and SSL checks will appear here.
                </p>
              </div>
            </section>
          ) : null}

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">Configuration</h2>
            </div>
            <div className="ops-section__body">
              <dl className="ops-facts">
                <div>
                  <dt className="ops-fact__label">Base Domain</dt>
                  <dd className="ops-fact__value">{data.domain ?? 'Not configured'}</dd>
                </div>
                <div>
                  <dt className="ops-fact__label">HTTPS Mode</dt>
                  <dd className="ops-fact__value">
                    {data.https_enabled ? 'Enabled' : 'Disabled'}
                    <span className={`badge ${data.https_enabled ? 'badge-success' : 'badge-warning'}`}>
                      {data.acme_staging ? 'ACME Staging' : 'ACME Production'}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt className="ops-fact__label">ACME Email</dt>
                  <dd className="ops-fact__value">{data.acme_email ?? 'Not configured'}</dd>
                </div>
                <div>
                  <dt className="ops-fact__label">Managed Routes</dt>
                  <dd className="ops-fact__value">
                    {routes.length}
                    <p className="ops-section__hint">{activeRoutes} certificates active</p>
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">Caddy Runtime Files</h2>
            </div>
            <div className="ops-section__body">
              <div className="domains-runtime__list">
                <div>
                  <span className="domains-runtime__file">generated_globals.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.generated_globals_exists ? 'badge-success' : 'badge-danger'}`}
                  >
                    {data.caddy_runtime.generated_globals_exists ? 'present' : 'missing'}
                  </span>
                </div>
                <div>
                  <span className="domains-runtime__file">generated_site.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.generated_site_exists ? 'badge-success' : 'badge-danger'}`}
                  >
                    {data.caddy_runtime.generated_site_exists ? 'present' : 'missing'}
                  </span>
                </div>
                <div>
                  <span className="domains-runtime__file">marketplace_apps.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.marketplace_routes_exists ? 'badge-success' : 'badge-warning'}`}
                  >
                    {data.caddy_runtime.marketplace_routes_exists ? 'present' : 'missing'}
                  </span>
                </div>
                <div>
                  <span>Marketplace route entries</span>
                  <strong>{data.caddy_runtime.marketplace_route_count}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">Domain Routes</h2>
              <span className="badge badge-info">
                {liveChecks ? 'Live checks enabled' : 'Live checks disabled'}
              </span>
            </div>
            <div className="ops-section__body">
              {routes.length === 0 ? (
                <p className="ops-empty">No domain routes found yet.</p>
              ) : (
                <div className="ops-scroll" role="region" aria-label="Routes table" tabIndex={0}>
                  <table className="ops-table domains-routes__table">
                    <thead>
                      <tr>
                        <th scope="col">Host</th>
                        <th scope="col">Source</th>
                        <th scope="col">Target</th>
                        <th scope="col">SSL</th>
                        <th scope="col">DNS</th>
                        <th scope="col">Certificate</th>
                        <th scope="col">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {routes.map((route) => (
                        <tr key={route.host}>
                          <td>
                            <a
                              href={`${data.https_enabled ? 'https' : 'http'}://${route.host}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {route.host}
                            </a>
                          </td>
                          <td>
                            <span className={`badge ${route.source === 'dashboard' ? 'badge-info' : 'badge-warning'}`}>
                              {route.source}
                            </span>
                          </td>
                          <td>{route.target}</td>
                          <td>
                            <span className={`badge ${getSslBadgeClass(route.ssl_status)}`}>
                              {route.ssl_status}
                            </span>
                          </td>
                          <td>{formatDnsCell(route)}</td>
                          <td>{formatCertCell(route)}</td>
                          <td className="domains-routes__notes">{route.check_message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
