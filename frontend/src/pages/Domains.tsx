import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { fetchDomainsOverview, syncDomainRoutes } from '../api/domainsApi';
import { fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import type { DomainRouteStatus, DomainSslStatus } from '../types/domains';
import { formatDate } from '../utils/format';
import './Domains.css';

function getSslBadgeClass(status: DomainSslStatus): string {
  if (status === 'active') return 'badge-success';
  if (status === 'error') return 'badge-danger';
  if (status === 'disabled' || status === 'local') return 'badge-info';
  return 'badge-warning';
}

function isLocalDomain(domain: string | null): boolean {
  if (!domain) return true;
  const host = domain.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan')) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return true;
  }
  return false;
}

export default function Domains() {
  const { dict, locale } = useI18n();
  const [liveChecks, setLiveChecks] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [syncError, setSyncError] = useState('');

  const {
    data,
    isLoading,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['domains-overview', liveChecks],
    queryFn: () => fetchDomainsOverview(liveChecks),
    placeholderData: keepPreviousData,
  });

  const routes = data?.routes ?? [];
  const activeRoutes = routes.filter((route) => route.ssl_status === 'active').length;
  const localTarget = isLocalDomain(data?.domain ?? null);

  function formatDnsCell(route: DomainRouteStatus): string {
    if (route.dns_resolves === null) return dict.domainsDnsNotChecked;
    if (!route.dns_resolves) return dict.domainsDnsUnresolved;
    if (route.resolved_ips.length === 0) return dict.domainsDnsResolved;
    return `${dict.domainsDnsResolved}: ${route.resolved_ips.join(', ')}`;
  }

  function renderCertCell(route: DomainRouteStatus) {
    if (!route.cert_expiry && !route.cert_issuer) return '—';
    const expiryText = route.cert_expiry ? formatDate(route.cert_expiry, locale) : '';
    const daysText =
      typeof route.cert_days_remaining === 'number'
        ? fill(dict.domainsDaysLeft, { days: route.cert_days_remaining })
        : '';

    return (
      <div className="domains-cert">
        {expiryText ? (
          <span>
            {expiryText}
            {daysText ? ` (${daysText})` : ''}
          </span>
        ) : null}
        {route.cert_issuer ? (
          <span className="domains-cert__meta" title={route.cert_subject ?? undefined}>
            {route.cert_issuer}
          </span>
        ) : null}
      </div>
    );
  }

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
        <h1 className="ops-head__title">{dict.domainsTitle}</h1>
        <p className="ops-head__lede">{dict.domainsSubtitle}</p>
      </div>

      <div className="ops-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setLiveChecks((value) => !value)}
          disabled={isLoading || isFetching}
        >
          {liveChecks ? dict.domainsDisableLive : dict.domainsEnableLive}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void refetch()}
          disabled={isLoading || isFetching}
        >
          {isFetching ? dict.commonRefreshing : dict.commonRefresh}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleSyncRoutes()}
          disabled={syncing}
        >
          {syncing ? dict.domainsSyncing : dict.domainsSyncRoutes}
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

      {isLoading && !data ? <p className="ops-empty">{dict.domainsLoading}</p> : null}

      {data ? (
        <>
          {!data.configured ? (
            <section className="ops-section">
              <div className="ops-section__body">
                <h2 className="ops-section__title">{dict.domainsNotConfigured}</h2>
                <p className="ops-section__hint">{dict.domainsNotConfiguredHint}</p>
              </div>
            </section>
          ) : null}

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">{dict.domainsConfigTitle}</h2>
            </div>
            <div className="ops-section__body">
              <dl className="ops-facts">
                <div>
                  <dt className="ops-fact__label">{dict.domainsPrimaryDomain}</dt>
                  <dd className="ops-fact__value">{data.domain ?? '—'}</dd>
                </div>
                <div>
                  <dt className="ops-fact__label">{dict.domainsHttpsMode}</dt>
                  <dd className="ops-fact__value domains-fact__inline">
                    <span>{data.https_enabled ? dict.domainsHttpsEnabled : dict.domainsHttpsDisabled}</span>
                    {data.https_enabled ? (
                      <span
                        className={`badge ${
                          localTarget
                            ? 'badge-info'
                            : data.acme_staging
                              ? 'badge-warning'
                              : 'badge-success'
                        }`}
                      >
                        {localTarget
                          ? dict.domainsLocalCa
                          : data.acme_staging
                            ? dict.domainsAcmeStaging
                            : dict.domainsAcmeProd}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="ops-fact__label">{dict.domainsAcmeEmail}</dt>
                  <dd className="ops-fact__value">{data.acme_email ?? '—'}</dd>
                </div>
                <div>
                  <dt className="ops-fact__label">{dict.domainsManagedRoutes}</dt>
                  <dd className="ops-fact__value">
                    {routes.length}
                    <p className="ops-section__hint">
                      {fill(dict.domainsActiveCerts, { count: activeRoutes })}
                    </p>
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">{dict.domainsCaddyFiles}</h2>
            </div>
            <div className="ops-section__body">
              <div className="domains-runtime__list">
                <div>
                  <span className="domains-runtime__file">generated_globals.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.generated_globals_exists ? 'badge-success' : 'badge-danger'}`}
                  >
                    {data.caddy_runtime.generated_globals_exists ? dict.domainsPresent : dict.domainsMissing}
                  </span>
                </div>
                <div>
                  <span className="domains-runtime__file">generated_site.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.generated_site_exists ? 'badge-success' : 'badge-danger'}`}
                  >
                    {data.caddy_runtime.generated_site_exists ? dict.domainsPresent : dict.domainsMissing}
                  </span>
                </div>
                <div>
                  <span className="domains-runtime__file">marketplace_apps.caddy</span>
                  <span
                    className={`badge ${data.caddy_runtime.marketplace_routes_exists ? 'badge-success' : 'badge-warning'}`}
                  >
                    {data.caddy_runtime.marketplace_routes_exists ? dict.domainsPresent : dict.domainsMissing}
                  </span>
                </div>
                <div>
                  <span>{dict.domainsRouteEntries}</span>
                  <strong>{data.caddy_runtime.marketplace_route_count}</strong>
                </div>
              </div>
            </div>
          </section>

          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">{dict.domainsRoutesTitle}</h2>
              <span className="badge badge-info">
                {liveChecks ? dict.domainsLiveEnabled : dict.domainsLiveDisabled}
              </span>
            </div>
            <div className="ops-section__body">
              {routes.length === 0 ? (
                <p className="ops-empty">{dict.domainsNoRoutes}</p>
              ) : (
                <div className="ops-scroll" role="region" aria-label={dict.domainsRoutesTableAria} tabIndex={0}>
                  <table className="ops-table domains-routes__table">
                    <thead>
                      <tr>
                        <th scope="col">{dict.domainsColHost}</th>
                        <th scope="col">{dict.domainsColSource}</th>
                        <th scope="col">{dict.domainsColTarget}</th>
                        <th scope="col">{dict.domainsColSsl}</th>
                        <th scope="col">{dict.domainsColDns}</th>
                        <th scope="col">{dict.domainsColCert}</th>
                        <th scope="col">{dict.domainsColNotes}</th>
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
                          <td>{renderCertCell(route)}</td>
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
