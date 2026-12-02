import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  deployCustomCompose,
  deployMarketplaceTemplate,
  fetchInstalledApps,
  fetchMarketplaceTemplates,
  preflightMarketplaceTemplate,
  removeInstalledApp,
  updateInstalledApp,
} from '../api/marketplaceApi';
import ConfirmDialog from '../components/ConfirmDialog';
import { dockerStatusWord, fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import type {
  InstalledApp,
  MarketplaceDeployVolume,
  MarketplaceTemplate,
} from '../types/marketplace';
import { resolveAppUrl } from '../utils/format';
import './Marketplace.css';

const categories = ['all', 'dev', 'media', 'monitoring', 'productivity', 'security'];

export default function Marketplace() {
  const { dict, formatNumber } = useI18n();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [deployTemplateId, setDeployTemplateId] = useState<string>('');
  const [deployAppName, setDeployAppName] = useState('');
  const [deployHostPort, setDeployHostPort] = useState<string>('');
  const [deployEnvText, setDeployEnvText] = useState('');
  const [deployVolumesText, setDeployVolumesText] = useState('');
  const [deployMessage, setDeployMessage] = useState('');
  const [deploySuccessUrl, setDeploySuccessUrl] = useState('');
  const [deployError, setDeployError] = useState('');
  const [preflightErrors, setPreflightErrors] = useState<string[]>([]);
  const [deploying, setDeploying] = useState(false);

  const [pendingRemoveApp, setPendingRemoveApp] = useState<InstalledApp | null>(null);
  const [removeMessage, setRemoveMessage] = useState('');
  const [removeError, setRemoveError] = useState('');
  const [removingAppName, setRemovingAppName] = useState<string>('');
  const [updatingAppName, setUpdatingAppName] = useState<string>('');
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customPort, setCustomPort] = useState('');
  const [customYaml, setCustomYaml] = useState(
    'services:\n  app:\n    image: nginx:alpine\n    restart: unless-stopped\n',
  );
  const [customEnvText, setCustomEnvText] = useState('');
  const [customDeploying, setCustomDeploying] = useState(false);
  const [customError, setCustomError] = useState('');

  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === '') {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const nextCategory = category === 'all' ? '' : category;
  const { data: items = [], isLoading, error } = useQuery<MarketplaceTemplate[]>({
    queryKey: ['marketplace', nextCategory, debouncedSearch],
    queryFn: () => fetchMarketplaceTemplates(nextCategory, debouncedSearch),
  });
  const {
    data: installedApps = [],
    isLoading: loadingInstalled,
    error: installedError,
    refetch: refetchInstalled,
  } = useQuery<InstalledApp[]>({
    queryKey: ['marketplace-installed'],
    queryFn: fetchInstalledApps,
  });

  const installedTemplateIds = useMemo(
    () => new Set(installedApps.map((app) => app.template_id)),
    [installedApps],
  );
  const countLabel = useMemo(
    () => dict.marketTemplateCount(items.length, formatNumber),
    [dict, formatNumber, items.length],
  );
  const hasFilters = debouncedSearch !== '' || category !== 'all';

  function envMapToText(env: Record<string, string>): string {
    return Object.entries(env)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n');
  }

  function parseEnvText(text: string): Record<string, string> {
    const result: Record<string, string> = {};
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index <= 0) {
        throw new Error(`Invalid env line: ${trimmed}`);
      }
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1);
      result[key] = value;
    }
    return result;
  }

  function startDeploy(template: MarketplaceTemplate) {
    setDeployTemplateId(template.id);
    setDeployAppName(template.id);
    setDeployHostPort(String(template.default_port));
    setDeployEnvText(envMapToText(template.default_env));
    setDeployVolumesText('');
    setDeployMessage('');
    setDeploySuccessUrl('');
    setDeployError('');
    setPreflightErrors([]);
  }

  function parseVolumeText(text: string): MarketplaceDeployVolume[] {
    const volumes: MarketplaceDeployVolume[] = [];
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const separator = trimmed.indexOf(':');
      if (separator <= 0) {
        throw new Error(`Invalid volume line: ${trimmed}`);
      }

      const name = trimmed.slice(0, separator).trim();
      const mountPath = trimmed.slice(separator + 1).trim();
      if (!name || !mountPath) {
        throw new Error(`Invalid volume line: ${trimmed}`);
      }
      if (!mountPath.startsWith('/')) {
        throw new Error(`Volume mount path must be absolute: ${trimmed}`);
      }

      volumes.push({
        name,
        mount_path: mountPath,
      });
    }

    return volumes;
  }

  async function submitDeploy(event: FormEvent, templateId: string) {
    event.preventDefault();
    setDeployMessage('');
    setDeploySuccessUrl('');
    setDeployError('');
    setPreflightErrors([]);

    const hostPort = Number(deployHostPort);
    if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) {
      setDeployError('Host port must be an integer between 1 and 65535.');
      return;
    }

    try {
      const env = parseEnvText(deployEnvText);
      const volumes = parseVolumeText(deployVolumesText);
      setDeploying(true);
      const preflight = await preflightMarketplaceTemplate({
        template_id: templateId,
        app_name: deployAppName,
        host_port: hostPort,
        volumes,
      });
      if (!preflight.valid) {
        setPreflightErrors(preflight.errors);
        return;
      }

      const result = await deployMarketplaceTemplate({
        template_id: templateId,
        app_name: deployAppName,
        host_port: hostPort,
        env,
        volumes,
      });
      setDeployMessage(fill(dict.marketDeploySuccess, { name: result.app_name }));
      setDeploySuccessUrl((result.app_url ? resolveAppUrl(result.app_url) : null) ?? '');
      setDeployTemplateId('');
      await Promise.all([
        refetchInstalled(),
        queryClient.invalidateQueries({ queryKey: ['domains-overview'] }),
      ]);
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Deploy failed');
    } finally {
      setDeploying(false);
    }
  }

  async function handleUpdateInstalled(appName: string) {
    setRemoveMessage('');
    setRemoveError('');
    setUpdatingAppName(appName);
    try {
      await updateInstalledApp(appName);
      setRemoveMessage(fill(dict.marketUpdatedSuccess, { name: appName }));
      await refetchInstalled();
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Failed to update app');
    } finally {
      setUpdatingAppName('');
    }
  }

  async function handleDeployCustom(event: FormEvent) {
    event.preventDefault();
    setCustomError('');
    setDeployMessage('');
    setDeploySuccessUrl('');
    try {
      const env = parseEnvText(customEnvText);
      const parsedPort = customPort.trim() ? Number(customPort.trim()) : null;
      if (parsedPort !== null && (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)) {
        setCustomError('Host port must be an integer between 1 and 65535.');
        return;
      }
      setCustomDeploying(true);
      const result = await deployCustomCompose({
        app_name: customName.trim(),
        compose_yaml: customYaml,
        env,
        host_port: parsedPort,
      });
      setDeployMessage(fill(dict.marketDeploySuccess, { name: result.app_name }));
      setDeploySuccessUrl((result.app_url ? resolveAppUrl(result.app_url) : null) ?? '');
      setCustomOpen(false);
      setCustomName('');
      setCustomPort('');
      await Promise.all([
        refetchInstalled(),
        queryClient.invalidateQueries({ queryKey: ['domains-overview'] }),
      ]);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Failed to deploy custom stack');
    } finally {
      setCustomDeploying(false);
    }
  }

  async function handleConfirmRemove(purgeFiles: boolean) {
    if (!pendingRemoveApp) return;
    const appName = pendingRemoveApp.app_name;
    setRemoveMessage('');
    setRemoveError('');
    try {
      setRemovingAppName(appName);
      const result = await removeInstalledApp(appName, purgeFiles);
      setRemoveMessage(result.message || fill(dict.marketRemovedSuccess, { name: appName }));
      setPendingRemoveApp(null);
      await Promise.all([
        refetchInstalled(),
        queryClient.invalidateQueries({ queryKey: ['domains-overview'] }),
      ]);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Failed to remove app');
      setPendingRemoveApp(null);
    } finally {
      setRemovingAppName('');
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">{dict.marketTitle}</h1>
        <p className="ops-head__lede">{dict.marketSubtitle}</p>
      </div>

      <div className="ops-toolbar">
        <input
          className="input marketplace-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={dict.marketSearchPlaceholder}
          aria-label={dict.marketSearchPlaceholder}
        />
        <div className="marketplace-filters__chips">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              className={`btn ${category === item ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
            >
              {item}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setCustomError('');
            setCustomOpen((v) => !v);
          }}
        >
          {dict.marketCustomOpenBtn}
        </button>
      </div>

      {customOpen ? (
        <section className="ops-section">
          <div className="ops-section__head">
            <h2 className="ops-section__title">{dict.marketCustomTitle}</h2>
          </div>
          <div className="ops-section__body">
            <form className="marketplace-deploy" onSubmit={(e) => void handleDeployCustom(e)}>
              {customError ? (
                <div className="ops-note ops-note--error" role="alert">
                  {customError}
                </div>
              ) : null}
              <label>
                {dict.marketAppNameLabel}
                <input
                  className="input"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="my-stack"
                  required
                />
              </label>
              <label>
                {dict.marketCustomPortLabel}
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={65535}
                  value={customPort}
                  onChange={(e) => setCustomPort(e.target.value)}
                  placeholder="8080"
                />
              </label>
              <label>
                {dict.marketCustomYamlLabel}
                <textarea
                  className="input marketplace-deploy__env"
                  value={customYaml}
                  onChange={(e) => setCustomYaml(e.target.value)}
                  rows={8}
                  required
                />
              </label>
              <label>
                {dict.marketEnvLabel}
                <textarea
                  className="input marketplace-deploy__env"
                  value={customEnvText}
                  onChange={(e) => setCustomEnvText(e.target.value)}
                />
              </label>
              <div className="marketplace-deploy__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setCustomOpen(false)}
                  disabled={customDeploying}
                >
                  {dict.commonCancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={customDeploying}>
                  {customDeploying ? dict.marketDeploying : dict.marketCustomDeployBtn}
                </button>
              </div>
            </form>
          </div>
        </section>
      ) : null}

      {removeError ? (
        <div className="ops-note ops-note--error" role="alert">
          {removeError}
        </div>
      ) : null}
      {deployMessage ? (
        <div className="ops-note ops-note--ok marketplace-notice" role="status">
          <span>{deployMessage}</span>
          {deploySuccessUrl ? (
            <a
              className="btn btn-secondary"
              href={deploySuccessUrl}
              target="_blank"
              rel="noreferrer"
            >
              {dict.commonOpenApp}
            </a>
          ) : null}
        </div>
      ) : null}
      {removeMessage ? (
        <div className="ops-note ops-note--ok" role="status">
          {removeMessage}
        </div>
      ) : null}

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.marketInstalledTitle}</h2>
        </div>
        <div className="ops-section__body">
          {installedError ? (
            <div className="ops-note ops-note--error" role="alert">
              {installedError instanceof Error ? installedError.message : dict.marketInstalledError}
            </div>
          ) : loadingInstalled ? (
            <p className="ops-empty">{dict.marketLoadingInstalled}</p>
          ) : installedApps.length === 0 ? (
            <p className="ops-empty">{dict.marketNoInstalled}</p>
          ) : (
            <div className="marketplace-installed__list">
              {installedApps.map((app) => {
                const isOrphan = app.status === 'not-found';
                const resolvedUrl = app.app_url ? resolveAppUrl(app.app_url) : '';
                return (
                  <div className="marketplace-installed__item" key={app.id}>
                    <div className="marketplace-installed__info">
                      <div className="marketplace-catalog__titlerow">
                        <h3>{app.app_name}</h3>
                        {isOrphan ? (
                          <span className="badge badge-warning">{dict.marketOrphanWarning}</span>
                        ) : null}
                      </div>
                      <p>
                        {fill(dict.marketOnPort, {
                          template: app.template_id,
                          port: app.host_port,
                          status: dockerStatusWord(dict, app.status),
                        })}
                      </p>
                    </div>
                    <div className="marketplace-installed__actions">
                      {resolvedUrl && !isOrphan ? (
                        <a
                          className="btn btn-secondary"
                          href={resolvedUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {dict.commonOpenApp}
                        </a>
                      ) : null}
                      {!isOrphan ? (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void handleUpdateInstalled(app.app_name)}
                          disabled={updatingAppName === app.app_name || removingAppName === app.app_name}
                        >
                          {updatingAppName === app.app_name ? dict.marketUpdating : dict.marketUpdateBtn}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => setPendingRemoveApp(app)}
                        disabled={removingAppName === app.app_name}
                      >
                        {removingAppName === app.app_name ? dict.marketRemoving : dict.marketRemoveBtn}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.marketCatalogTitle}</h2>
          {!isLoading && !error ? <span className="badge badge-info">{countLabel}</span> : null}
        </div>
        <div className="ops-section__body marketplace-catalog">
          {error ? (
            <div className="ops-note ops-note--error" role="alert">
              {error instanceof Error ? error.message : 'Failed to load marketplace'}
            </div>
          ) : isLoading ? (
            <p className="ops-empty">{dict.marketLoadingTemplates}</p>
          ) : items.length === 0 ? (
            <p className="ops-empty">
              {hasFilters ? dict.marketNoMatches : dict.marketEmptyCatalog}
            </p>
          ) : (
            <div className="marketplace-catalog__list">
              {items.map((template) => {
                const isInstalled = installedTemplateIds.has(template.id);
                return (
                  <article className="marketplace-catalog__item" key={template.id}>
                    <div className="marketplace-catalog__info">
                      <div className="marketplace-catalog__titlerow">
                        <h3>{template.name}</h3>
                        <span className="badge badge-warning">{template.category}</span>
                        {isInstalled ? (
                          <span className="badge badge-success">{dict.marketInstalledBadge}</span>
                        ) : null}
                      </div>
                      <p className="marketplace-catalog__description">{template.description}</p>
                      <div className="marketplace-catalog__meta">
                        <span>{fill(dict.marketImageLabel, { image: template.image })}</span>
                        <span>{fill(dict.marketDefaultPortLabel, { port: template.default_port })}</span>
                      </div>
                    </div>
                    <div className="marketplace-catalog__actions">
                      <a
                        className="btn btn-secondary"
                        href={template.homepage}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {dict.marketDocs}
                        <span className="visually-hidden">
                          {' '}
                          {fill(dict.marketDocsFor, { name: template.name }).replace(/^Docs\s*/i, '')}
                        </span>
                      </a>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => startDeploy(template)}
                      >
                        {dict.marketDeploy}
                        <span className="visually-hidden"> {template.name}</span>
                      </button>
                    </div>

                    {deployTemplateId === template.id ? (
                      <form
                        className="marketplace-deploy"
                        onSubmit={(e) => void submitDeploy(e, template.id)}
                      >
                        <h4>{fill(dict.marketDeployModalTitle, { name: template.name })}</h4>
                        {deployError ? (
                          <div className="ops-note ops-note--error" role="alert">
                            {deployError}
                          </div>
                        ) : null}
                        {preflightErrors.length > 0 ? (
                          <div className="ops-note ops-note--error" role="alert">
                            {preflightErrors.join(' ')}
                          </div>
                        ) : null}
                        <label>
                          {dict.marketAppNameLabel}
                          <input
                            className="input"
                            value={deployAppName}
                            onChange={(e) => setDeployAppName(e.target.value)}
                            placeholder="my-app"
                          />
                        </label>
                        <label>
                          {dict.marketHostPortLabel}
                          <input
                            className="input"
                            type="number"
                            value={deployHostPort}
                            onChange={(e) => setDeployHostPort(e.target.value)}
                            min={1}
                            max={65535}
                          />
                          <span className="ops-section__hint">
                            {fill(dict.marketContainerPortHint, { port: template.container_port })}
                          </span>
                        </label>
                        <label>
                          {dict.marketEnvLabel}
                          <textarea
                            className="input marketplace-deploy__env"
                            value={deployEnvText}
                            onChange={(e) => setDeployEnvText(e.target.value)}
                          />
                        </label>
                        <label>
                          {dict.marketVolumesLabel}
                          <textarea
                            className="input marketplace-deploy__env"
                            value={deployVolumesText}
                            onChange={(e) => setDeployVolumesText(e.target.value)}
                            placeholder="gitea_data:/data"
                          />
                        </label>
                        <div className="marketplace-deploy__actions">
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => {
                              setDeployTemplateId('');
                              setDeployError('');
                              setPreflightErrors([]);
                            }}
                            disabled={deploying}
                          >
                            {dict.commonCancel}
                          </button>
                          <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={deploying}
                          >
                            {deploying ? dict.marketDeploying : dict.marketDeployNowBtn}
                          </button>
                        </div>
                      </form>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={pendingRemoveApp !== null}
        title={pendingRemoveApp ? fill(dict.marketRemoveTitle, { name: pendingRemoveApp.app_name }) : ''}
        description={dict.marketRemoveDesc}
        confirmLabel={dict.marketRemoveBtn}
        cancelLabel={dict.commonCancel}
        danger
        busy={removingAppName !== ''}
        checkboxLabel={dict.marketPurgeFilesOpt}
        onConfirm={(purge) => void handleConfirmRemove(purge)}
        onCancel={() => setPendingRemoveApp(null)}
      />
    </div>
  );
}
