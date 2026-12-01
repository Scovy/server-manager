import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import {
  deployMarketplaceTemplate,
  fetchInstalledApps,
  fetchMarketplaceTemplates,
  preflightMarketplaceTemplate,
  removeInstalledApp,
} from '../api/marketplaceApi';
import type {
  InstalledApp,
  MarketplaceDeployVolume,
  MarketplaceTemplate,
} from '../types/marketplace';
import './Marketplace.css';

const categories = ['all', 'dev', 'media', 'monitoring', 'productivity', 'security'];

export default function Marketplace() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [deployTemplateId, setDeployTemplateId] = useState<string>('');
  const [deployAppName, setDeployAppName] = useState('');
  const [deployHostPort, setDeployHostPort] = useState<string>('');
  const [deployEnvText, setDeployEnvText] = useState('');
  const [deployVolumesText, setDeployVolumesText] = useState('');
  const [deployMessage, setDeployMessage] = useState('');
  const [deployError, setDeployError] = useState('');
  const [preflightErrors, setPreflightErrors] = useState<string[]>([]);
  const [deploying, setDeploying] = useState(false);
  const [purgeOnRemove, setPurgeOnRemove] = useState(false);
  const [removeMessage, setRemoveMessage] = useState('');
  const [removingAppName, setRemovingAppName] = useState<string>('');
  const nextCategory = category === 'all' ? '' : category;
  const { data: items = [], isLoading, error } = useQuery<MarketplaceTemplate[]>({
    queryKey: ['marketplace', nextCategory, search],
    queryFn: () => fetchMarketplaceTemplates(nextCategory, search),
  });
  const {
    data: installedApps = [],
    isLoading: loadingInstalled,
    refetch: refetchInstalled,
  } = useQuery<InstalledApp[]>({
    queryKey: ['marketplace-installed'],
    queryFn: fetchInstalledApps,
  });

  const countLabel = useMemo(() => `${items.length} template${items.length === 1 ? '' : 's'}`, [items]);
  const hasFilters = search.trim() !== '' || category !== 'all';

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

  async function submitDeploy(templateId: string) {
    setDeployMessage('');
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
      setDeployMessage(`Deployed ${result.app_name} on port ${result.host_port}.`);
      setDeployTemplateId('');
      await refetchInstalled();
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Deploy failed');
    } finally {
      setDeploying(false);
    }
  }

  async function handleRemove(appName: string) {
    setRemoveMessage('');
    setDeployError('');
    setPreflightErrors([]);
    try {
      setRemovingAppName(appName);
      const result = await removeInstalledApp(appName, purgeOnRemove);
      setRemoveMessage(result.message);
      await refetchInstalled();
    } catch (err) {
      setDeployError(err instanceof Error ? err.message : 'Failed to remove app');
    } finally {
      setRemovingAppName('');
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">Marketplace</h1>
        <p className="ops-head__lede">Deploy prebuilt homelab apps with one click.</p>
      </div>

      <div className="ops-toolbar">
        <input
          className="input marketplace-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search templates..."
          aria-label="Search templates"
        />
        <div className="marketplace-filters__chips">
          {categories.map((item) => (
            <button
              key={item}
              className={`btn ${category === item ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {deployError ? (
        <div className="ops-note ops-note--error" role="alert">
          {deployError}
        </div>
      ) : null}
      {deployMessage ? (
        <div className="ops-note ops-note--ok" role="status">
          {deployMessage}
        </div>
      ) : null}
      {removeMessage ? (
        <div className="ops-note ops-note--ok" role="status">
          {removeMessage}
        </div>
      ) : null}
      {preflightErrors.length > 0 ? (
        <div className="ops-note ops-note--error" role="alert">
          {preflightErrors.join(' ')}
        </div>
      ) : null}

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">Installed Apps</h2>
          <label className="marketplace-installed__purge">
            <input
              type="checkbox"
              checked={purgeOnRemove}
              onChange={(e) => setPurgeOnRemove(e.target.checked)}
            />
            Purge app files on remove
          </label>
        </div>
        <div className="ops-section__body">
          {loadingInstalled ? <p className="ops-empty">Loading installed apps...</p> : null}
          {!loadingInstalled && installedApps.length === 0 ? (
            <p className="ops-empty">No installed apps yet.</p>
          ) : null}
          {!loadingInstalled && installedApps.length > 0 ? (
            <div className="marketplace-installed__list">
              {installedApps.map((app) => (
                <div className="marketplace-installed__item" key={app.id}>
                  <div>
                    <h3>{app.app_name}</h3>
                    <p>
                      {app.template_id} on port {app.host_port} ({app.status})
                    </p>
                  </div>
                  <button
                    className="btn btn-secondary"
                    onClick={() => void handleRemove(app.app_name)}
                    disabled={removingAppName === app.app_name}
                  >
                    {removingAppName === app.app_name ? 'Removing...' : 'Remove'}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">Catalog</h2>
          {!isLoading && !error ? <span className="badge badge-info">{countLabel}</span> : null}
        </div>
        <div className="ops-section__body marketplace-catalog">
          {error ? (
            <div className="ops-note ops-note--error" role="alert">
              {error instanceof Error ? error.message : 'Failed to load marketplace'}
            </div>
          ) : isLoading ? (
            <p className="ops-empty">Loading templates...</p>
          ) : items.length === 0 ? (
            <p className="ops-empty">
              {hasFilters ? 'No templates match the current filters.' : 'No templates are available.'}
            </p>
          ) : (
            <div className="marketplace-catalog__list">
              {items.map((template) => (
                <article className="marketplace-catalog__item" key={template.id}>
                  <div className="marketplace-catalog__info">
                    <div className="marketplace-catalog__titlerow">
                      <h3>{template.name}</h3>
                      <span className="badge badge-warning">{template.category}</span>
                    </div>
                    <p className="marketplace-catalog__description">{template.description}</p>
                    <div className="marketplace-catalog__meta">
                      <span>Image: {template.image}</span>
                      <span>Default Port: {template.default_port}</span>
                    </div>
                  </div>
                  <div className="marketplace-catalog__actions">
                    <a
                      className="btn btn-secondary"
                      href={template.homepage}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Docs
                      <span className="visually-hidden"> for {template.name}</span>
                    </a>
                    <button className="btn btn-primary" onClick={() => startDeploy(template)}>
                      Deploy
                      <span className="visually-hidden"> {template.name}</span>
                    </button>
                  </div>

                  {deployTemplateId === template.id ? (
                    <div className="marketplace-deploy">
                      <h4>Deploy {template.name}</h4>
                      <label>
                        App Name
                        <input
                          className="input"
                          value={deployAppName}
                          onChange={(e) => setDeployAppName(e.target.value)}
                          placeholder="my-app"
                        />
                      </label>
                      <label>
                        Host Port
                        <input
                          className="input"
                          type="number"
                          value={deployHostPort}
                          onChange={(e) => setDeployHostPort(e.target.value)}
                          min={1}
                          max={65535}
                        />
                      </label>
                      <label>
                        Environment (KEY=VALUE)
                        <textarea
                          className="input marketplace-deploy__env"
                          value={deployEnvText}
                          onChange={(e) => setDeployEnvText(e.target.value)}
                        />
                      </label>
                      <label>
                        Volumes (VOLUME_NAME:/container/path)
                        <textarea
                          className="input marketplace-deploy__env"
                          value={deployVolumesText}
                          onChange={(e) => setDeployVolumesText(e.target.value)}
                          placeholder="gitea_data:/data"
                        />
                      </label>
                      <div className="marketplace-deploy__actions">
                        <button
                          className="btn btn-secondary"
                          onClick={() => setDeployTemplateId('')}
                          disabled={deploying}
                        >
                          Cancel
                        </button>
                        <button
                          className="btn btn-primary"
                          onClick={() => void submitDeploy(template.id)}
                          disabled={deploying}
                        >
                          {deploying ? 'Deploying...' : 'Confirm Deploy'}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
