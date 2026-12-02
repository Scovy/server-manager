import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { parseDocument } from 'yaml';
import {
  applyContainerChanges,
  fetchCompose,
  fetchContainer,
  fetchContainerStats,
  fetchContainers,
  fetchEnvText,
  removeContainer,
  runContainerAction,
  updateCompose,
  updateContainerStack,
  updateEnvText,
} from '../api/containersApi';
import { fetchInstalledApps } from '../api/marketplaceApi';
import ConfirmDialog from '../components/ConfirmDialog';
import ContainerConfigPanel, { type EnvRow } from '../components/containers/ContainerConfigPanel';
import ContainerLogsPanel from '../components/containers/ContainerLogsPanel';
import ExecTerminal from '../components/ExecTerminal';
import { dockerStatusWord, fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import type { ContainerDetail, ContainerItem, ContainerStats } from '../types/containers';
import type { InstalledApp } from '../types/marketplace';
import { resolveAppUrl } from '../utils/format';
import './Containers.css';

type ContainerAction = 'start' | 'stop' | 'restart' | 'kill';
type DetailTab = 'overview' | 'logs' | 'config' | 'terminal';

const SECRET_KEY_PATTERN = /(pass|secret|token|key|pwd|auth|credential|private)/i;

function createRowId(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERN.test(key.trim());
}

function parseEnvRows(content: string): EnvRow[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      const key = line.slice(0, index).trim();
      const value = line.slice(index + 1);
      const secret = isSecretKey(key);
      return {
        id: createRowId(),
        key,
        value,
        isSecret: secret,
        masked: secret,
      };
    });
}

function envRowsToText(rows: EnvRow[]): string {
  if (rows.length === 0) return '';
  const lines = rows
    .map((row) => `${row.key.trim()}=${row.value}`)
    .filter((line) => !line.startsWith('='));
  return lines.join('\n') + '\n';
}

function statusBadgeClass(status: string): string {
  if (status === 'running') return 'badge-success';
  if (status === 'paused' || status === 'restarting') return 'badge-warning';
  return 'badge-danger';
}

// Backend errors can embed raw Docker internals (local socket/npipe URLs);
// those never belong in the UI, only in the browser console.
function sanitizeDetail(detail: string): string {
  const withoutUrls = detail
    .replace(/\b(?:https?|http\+docker|unix|docker|ws|tcp):\/\/\S+/gi, '(see server logs)')
    .trim();
  return withoutUrls.length > 140 ? `${withoutUrls.slice(0, 137)}…` : withoutUrls;
}

function formatPublishedPorts(ports: Record<string, unknown>): string[] {
  const entries: string[] = [];
  for (const [containerSpec, binding] of Object.entries(ports)) {
    if (!Array.isArray(binding) || binding.length === 0) continue;
    for (const item of binding) {
      if (!item || typeof item !== 'object') continue;
      const hostPort = (item as { HostPort?: string }).HostPort;
      const hostIp = (item as { HostIp?: string }).HostIp;
      if (!hostPort) continue;
      const prefix = hostIp && hostIp !== '0.0.0.0' && hostIp !== '::' ? `${hostIp}:` : '';
      entries.push(`${prefix}${hostPort} -> ${containerSpec}`);
    }
  }
  return entries;
}

function resolveContainerUrl(
  container: ContainerDetail | null,
  appUrlsByContainer: Record<string, string>,
): string | null {
  if (!container) return null;

  const normalizedName = container.name.startsWith('/') ? container.name.slice(1) : container.name;
  const marketplaceUrl = appUrlsByContainer[normalizedName];
  if (marketplaceUrl) {
    return resolveAppUrl(marketplaceUrl);
  }

  const preferredContainerPorts = [80, 8080, 3000, 8096, 9000, 5000];
  const candidates: Array<{ containerPort: number; hostPort: number; hostIp: string }> = [];
  const ports = container.ports as Record<string, unknown>;

  for (const [containerSpec, binding] of Object.entries(ports)) {
    if (!Array.isArray(binding) || binding.length === 0) continue;

    const [containerPortRaw] = containerSpec.split('/');
    const containerPort = Number(containerPortRaw);
    if (!Number.isInteger(containerPort)) continue;

    for (const item of binding) {
      if (!item || typeof item !== 'object') continue;
      const hostPortRaw = (item as { HostPort?: string }).HostPort;
      const hostIpRaw = (item as { HostIp?: string }).HostIp;
      const hostPort = Number(hostPortRaw);
      if (!Number.isInteger(hostPort)) continue;
      candidates.push({
        containerPort,
        hostPort,
        hostIp: hostIpRaw || '',
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aIndex = preferredContainerPorts.indexOf(a.containerPort);
    const bIndex = preferredContainerPorts.indexOf(b.containerPort);
    const aScore = aIndex === -1 ? 999 : aIndex;
    const bScore = bIndex === -1 ? 999 : bIndex;
    if (aScore !== bScore) return aScore - bScore;
    return a.hostPort - b.hostPort;
  });

  const selected = candidates[0];
  const host =
    selected.hostIp && selected.hostIp !== '0.0.0.0' && selected.hostIp !== '::'
      ? selected.hostIp
      : window.location.hostname;

  return `${window.location.protocol}//${host}:${selected.hostPort}`;
}

export default function Containers() {
  const { dict } = useI18n();
  const queryClient = useContext(QueryClientContext);

  const [containers, setContainers] = useState<ContainerItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [selected, setSelected] = useState<ContainerDetail | null>(null);
  const [stats, setStats] = useState<ContainerStats | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [terminalShell, setTerminalShell] = useState<'/bin/sh' | '/bin/bash'>('/bin/sh');
  const [terminalSessionKey, setTerminalSessionKey] = useState(0);

  const [composeAvailable, setComposeAvailable] = useState(false);
  const [composeText, setComposeText] = useState('');
  const [composePath, setComposePath] = useState('');
  const [envRows, setEnvRows] = useState<EnvRow[]>([]);
  const [envNotice, setEnvNotice] = useState('');
  const [configDirty, setConfigDirty] = useState(false);
  const [savingCompose, setSavingCompose] = useState(false);
  const [savingEnv, setSavingEnv] = useState(false);
  const [applyingChanges, setApplyingChanges] = useState(false);

  const [includeStopped, setIncludeStopped] = useState(true);
  const [appUrlsByContainer, setAppUrlsByContainer] = useState<Record<string, string>>({});
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrorKind, setLoadErrorKind] = useState<'docker' | 'generic' | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busyAction, setBusyAction] = useState<ContainerAction | 'remove' | 'update' | null>(null);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);

  const selectedIdRef = useRef<string>('');
  const loadSeqRef = useRef<number>(0);

  const visibleContainers = useMemo(() => {
    const sorted = [...containers].sort((a, b) => a.name.localeCompare(b.name));
    const query = search.trim().toLowerCase();
    if (!query) return sorted;
    return sorted.filter(
      (container) =>
        container.name.toLowerCase().includes(query) ||
        container.image.toLowerCase().includes(query),
    );
  }, [containers, search]);

  const openAppUrl = useMemo(
    () => resolveContainerUrl(selected, appUrlsByContainer),
    [selected, appUrlsByContainer],
  );

  const publishedPorts = useMemo(
    () => (selected ? formatPublishedPorts(selected.ports as Record<string, unknown>) : []),
    [selected],
  );

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadContainers = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setRefreshing(true);
    try {
      const data = await fetchContainers(includeStopped);
      if (seq !== loadSeqRef.current) return;
      setContainers(data);
      setHasLoaded(true);
      setLoadErrorKind(null);

      const sorted = [...data].sort((a, b) => a.name.localeCompare(b.name));
      const preferredId = selectedIdRef.current;
      const preferredExists = preferredId
        ? sorted.some((container) => container.id === preferredId)
        : false;
      setSelectedId(preferredExists ? preferredId : sorted[0]?.id || '');

      void fetchInstalledApps()
        .then((installedApps) => {
          if (seq !== loadSeqRef.current) return;
          setAppUrlsByContainer(
            installedApps.reduce<Record<string, string>>((acc, app: InstalledApp) => {
              if (app.app_url) {
                acc[app.container_name] = app.app_url;
                acc[app.app_name] = app.app_url;
              }
              return acc;
            }, {}),
          );
        })
        .catch(() => {
          // Non-critical mapping; preserve previous values.
        });
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      console.error('Failed to load containers');
      const raw = err instanceof Error ? err.message : String(err);
      setLoadErrorKind(/docker unavailable/i.test(raw) ? 'docker' : 'generic');
    } finally {
      if (seq === loadSeqRef.current) setRefreshing(false);
    }
  }, [includeStopped]);

  useEffect(() => {
    void loadContainers();
  }, [loadContainers]);

  const refreshSelectedSnapshot = useCallback(async (id: string) => {
    try {
      const [containerData, statData] = await Promise.all([
        fetchContainer(id),
        fetchContainerStats(id).catch(() => null),
      ]);
      if (selectedIdRef.current === id) {
        setSelected(containerData);
        if (statData) setStats(statData);
      }
    } catch {
      // List refresh handles removed containers.
    }
  }, []);

  useEffect(() => {
    setSelected(null);
    setStats(null);
    setComposeAvailable(false);
    setComposeText('');
    setComposePath('');
    setEnvRows([]);
    setEnvNotice('');
    setConfigDirty(false);
    setMessage('');
    setError('');
    setTerminalSessionKey(0);

    if (!selectedId) {
      setDetailsLoading(false);
      return;
    }

    setDetailsLoading(true);
    let cancelled = false;

    const loadDetails = async () => {
      try {
        const [containerData, statData] = await Promise.all([
          fetchContainer(selectedId),
          fetchContainerStats(selectedId).catch(() => null),
        ]);
        if (cancelled) return;
        setSelected(containerData);
        setStats(statData);

        let skipEnvFetch = false;
        try {
          const compose = await fetchCompose(selectedId);
          if (!cancelled) {
            setComposeAvailable(true);
            setComposePath(compose.path);
            setComposeText(compose.content);
          }
        } catch (err) {
          if (!cancelled) {
            setComposeAvailable(false);
            setComposePath(dict.containersComposeUnavailable);
            setComposeText(`# ${dict.containersComposeUnavailable}\n`);
          }
          if (/not found/i.test(err instanceof Error ? err.message : '')) {
            skipEnvFetch = true;
            if (!cancelled) {
              setEnvNotice(dict.containersEnvNoProject);
            }
          }
        }

        if (!skipEnvFetch) {
          try {
            const envPayload = await fetchEnvText(selectedId);
            if (!cancelled) {
              setEnvRows(parseEnvRows(envPayload.content));
              setEnvNotice('');
            }
          } catch (err) {
            if (!cancelled) {
              setEnvRows([]);
              setEnvNotice(
                /not found/i.test(err instanceof Error ? err.message : '')
                  ? dict.containersEnvNoFile
                  : '',
              );
            }
          }
        }
        if (!cancelled) setDetailsLoading(false);
      } catch (err) {
        if (cancelled) return;
        const detail = err instanceof Error ? err.message : 'Failed to load container details';
        if (/not found|404/i.test(detail)) {
          setDetailsLoading(false);
          setRecoveryNotice(dict.containersNotFoundRefresh);
          void loadContainers();
        } else {
          setDetailsLoading(false);
          setError(sanitizeDetail(detail));
        }
      }
    };

    void loadDetails();

    return () => {
      cancelled = true;
    };
  }, [
    selectedId,
    loadContainers,
    dict.containersComposeUnavailable,
    dict.containersEnvNoProject,
    dict.containersEnvNoFile,
    dict.containersNotFoundRefresh,
  ]);

  // Poll container stats only when the selected container is running and tab is visible.
  useEffect(() => {
    if (!selected || selected.id !== selectedId || selected.status !== 'running') {
      return;
    }

    let cancelled = false;
    let recovered = false;

    const pollStats = () => {
      if (document.hidden) return;
      void fetchContainerStats(selectedId)
        .then((nextStats) => {
          if (!cancelled) setStats(nextStats);
        })
        .catch((err) => {
          if (cancelled || recovered) return;
          const detail = err instanceof Error ? err.message : '';
          if (/not found|404/i.test(detail)) {
            recovered = true;
            setRecoveryNotice(dict.containersNotFoundRefresh);
            void loadContainers();
          }
        });
    };

    const timer = window.setInterval(pollStats, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selected, selectedId, loadContainers, dict.containersNotFoundRefresh]);

  const handleLogsNotFound = useCallback(() => {
    setRecoveryNotice(dict.containersNotFoundRefresh);
    void loadContainers();
  }, [dict.containersNotFoundRefresh, loadContainers]);

  async function onAction(action: ContainerAction) {
    const id = selectedId;
    if (!id) return;
    setBusyAction(action);
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      await runContainerAction(id, action);
      if (selectedIdRef.current === id) {
        setMessage(fill(dict.containersActionDone, { action }));
      }
      await Promise.all([loadContainers(), refreshSelectedSnapshot(id)]);
    } catch (err) {
      if (selectedIdRef.current === id) {
        setError(
          sanitizeDetail(err instanceof Error ? err.message : `Failed to ${action} container`),
        );
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmRemove(removeVolumes: boolean) {
    const id = selectedId;
    if (!id) return;
    setBusyAction('remove');
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      await removeContainer(id, removeVolumes);
      setRemoveDialogOpen(false);
      if (selectedIdRef.current === id) setMessage(dict.containersRemovedNotice);
      await loadContainers();
      if (queryClient) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['marketplace-installed'] }),
          queryClient.invalidateQueries({ queryKey: ['domains-overview'] }),
        ]);
      }
    } catch (err) {
      setRemoveDialogOpen(false);
      if (selectedIdRef.current === id) {
        setError(sanitizeDetail(err instanceof Error ? err.message : 'Failed to remove container'));
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmUpdate() {
    const id = selectedId;
    if (!id || !composeAvailable) return;
    setBusyAction('update');
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      await updateContainerStack(id);
      setUpdateDialogOpen(false);
      if (selectedIdRef.current === id) setMessage(dict.containersUpdatedNotice);
      await Promise.all([loadContainers(), refreshSelectedSnapshot(id)]);
    } catch (err) {
      setUpdateDialogOpen(false);
      if (selectedIdRef.current === id) {
        setError(sanitizeDetail(err instanceof Error ? err.message : 'Failed to update stack'));
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function onSaveCompose() {
    const id = selectedId;
    if (!id || !composeAvailable) return;
    setSavingCompose(true);
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      const parsed = parseDocument(composeText);
      if (parsed.errors.length > 0) {
        throw new Error(`Invalid YAML: ${parsed.errors[0].message}`);
      }
      await updateCompose(id, composeText);
      if (selectedIdRef.current === id) {
        setConfigDirty(false);
        setMessage(dict.containersComposeSaved);
      }
    } catch (err) {
      if (selectedIdRef.current === id) {
        setError(sanitizeDetail(err instanceof Error ? err.message : 'Failed to save compose file'));
      }
    } finally {
      setSavingCompose(false);
    }
  }

  async function onSaveEnv() {
    const id = selectedId;
    if (!id || !composeAvailable) return;
    setSavingEnv(true);
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      const nextEnvText = envRowsToText(envRows);
      await updateEnvText(id, nextEnvText);
      if (selectedIdRef.current === id) {
        setConfigDirty(false);
        setMessage(dict.containersEnvSaved);
      }
    } catch (err) {
      if (selectedIdRef.current === id) {
        setError(sanitizeDetail(err instanceof Error ? err.message : 'Failed to save env file'));
      }
    } finally {
      setSavingEnv(false);
    }
  }

  function updateEnvRow(id: string, field: 'key' | 'value', value: string) {
    setConfigDirty(true);
    setEnvRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const nextKey = field === 'key' ? value : row.key;
        const secret = isSecretKey(nextKey);
        return {
          ...row,
          [field]: value,
          isSecret: secret,
          masked: secret ? row.masked : false,
        };
      }),
    );
  }

  function addEnvRow() {
    setConfigDirty(true);
    setEnvRows((prev) => [
      ...prev,
      {
        id: createRowId(),
        key: '',
        value: '',
        isSecret: false,
        masked: false,
      },
    ]);
  }

  function removeEnvRow(id: string) {
    setConfigDirty(true);
    setEnvRows((prev) => prev.filter((row) => row.id !== id));
  }

  function toggleEnvMask(id: string) {
    setEnvRows((prev) => prev.map((row) => (row.id === id ? { ...row, masked: !row.masked } : row)));
  }

  async function onApplyChanges() {
    const id = selectedId;
    if (!id || !composeAvailable) return;
    setApplyingChanges(true);
    setMessage('');
    setError('');
    setRecoveryNotice('');
    try {
      const output = await applyContainerChanges(id);
      if (selectedIdRef.current === id) {
        setConfigDirty(false);
        setMessage(output ? `${dict.containersApplyChanges}: ${output}` : dict.containersComposeSaved);
      }
      await Promise.all([loadContainers(), refreshSelectedSnapshot(id)]);
    } catch (err) {
      if (selectedIdRef.current === id) {
        setError(
          sanitizeDetail(err instanceof Error ? err.message : 'Failed to apply compose changes'),
        );
      }
    } finally {
      setApplyingChanges(false);
    }
  }

  const isRunning = selected?.status === 'running';

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">{dict.containersTitle}</h1>
        <p className="ops-head__lede">
          {dict.containersTabOverview} · {dict.containersTabLogs} · {dict.containersTabConfig} ·{' '}
          {dict.containersTabTerminal}
        </p>
      </div>

      <div className="ops-toolbar">
        <label className="containers-toggle" htmlFor="include-stopped">
          <input
            id="include-stopped"
            type="checkbox"
            checked={includeStopped}
            onChange={(e) => setIncludeStopped(e.target.checked)}
          />
          {dict.containersIncludeStopped}
        </label>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadContainers()}
          disabled={refreshing}
          data-testid="containers-refresh"
        >
          {dict.commonRefresh}
        </button>
        {refreshing && hasLoaded ? (
          <span className="containers-refreshing" role="status" data-testid="containers-refreshing">
            {dict.commonRefreshing}
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="ops-note ops-note--error" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="ops-note ops-note--ok" role="status">
          {message}
        </div>
      ) : null}
      {recoveryNotice ? (
        <div className="ops-note ops-note--ok" role="status">
          {recoveryNotice}
        </div>
      ) : null}

      {loadErrorKind && containers.length > 0 ? (
        <div
          className="ops-note ops-note--warn containers-stale"
          role="alert"
          data-testid="containers-stale"
        >
          <span>{dict.containersStaleBanner}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void loadContainers()}
            disabled={refreshing}
          >
            {dict.commonRetry}
          </button>
        </div>
      ) : null}

      {!hasLoaded && !loadErrorKind ? (
        <p className="ops-empty" role="status" data-testid="containers-loading">
          {dict.containersLoading}
        </p>
      ) : loadErrorKind && containers.length === 0 ? (
        <div className="ops-section" role="alert" data-testid="containers-error">
          <div className="ops-section__body">
            <h2 className="ops-section__title containers-error__title">
              {loadErrorKind === 'docker'
                ? dict.containersDockerUnavailableTitle
                : dict.containersLoadErrorTitle}
            </h2>
            <p className="ops-section__hint">
              {loadErrorKind === 'docker'
                ? dict.containersDockerUnavailableBody
                : dict.containersLoadErrorBody}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void loadContainers()}
              disabled={refreshing}
              data-testid="containers-retry"
            >
              {dict.commonRetry}
            </button>
          </div>
        </div>
      ) : (
        <div className="containers-grid">
          <section className="ops-section">
            <div className="ops-section__head">
              <h2 className="ops-section__title">{dict.containersTitle}</h2>
            </div>
            <div className="ops-section__body">
              <input
                type="search"
                className="input"
                placeholder={dict.containersSearchPlaceholder}
                aria-label={dict.containersSearchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                data-testid="containers-search"
              />
              {visibleContainers.length === 0 ? (
                <p className="ops-empty" data-testid="containers-empty-list">
                  {search.trim() ? dict.containersEmptySearch : dict.containersEmptyList}
                </p>
              ) : (
                <div className="containers-list__items" data-testid="containers-list">
                  {visibleContainers.map((container) => (
                    <button
                      type="button"
                      key={container.id}
                      className={`containers-list__item ${selectedId === container.id ? 'is-active' : ''}`}
                      aria-pressed={selectedId === container.id}
                      onClick={() => setSelectedId(container.id)}
                    >
                      <div className="containers-list__row">
                        <strong>{container.name}</strong>
                        <span className={`badge ${statusBadgeClass(container.status)}`}>
                          {dockerStatusWord(dict, container.status)}
                        </span>
                      </div>
                      <div className="containers-list__meta">
                        <span title={container.image}>{container.image}</span>
                        <span title={container.id}>{container.id}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="ops-section containers-detail" data-testid="containers-detail">
            <div className="ops-section__head containers-detail__head">
              <h2 className="ops-section__title">
                {selected && selected.id === selectedId ? selected.name : dict.containersTitle}
              </h2>
              {selected && selected.id === selectedId ? (
                <span className={`badge ${statusBadgeClass(selected.status)}`}>
                  {dockerStatusWord(dict, selected.status)}
                </span>
              ) : null}
            </div>
            <div className="ops-section__body">
              {!selected || selected.id !== selectedId ? (
                <p className="ops-empty">
                  {selectedId
                    ? detailsLoading
                      ? dict.containersLoadingDetails
                      : dict.containersLoadDetailsFailed
                    : dict.containersSelectPrompt}
                </p>
              ) : (
                <>
                  <div className="containers-detail__actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void onAction('start')}
                      disabled={isRunning || busyAction !== null}
                    >
                      {dict.containersActionStart}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void onAction('stop')}
                      disabled={!isRunning || busyAction !== null}
                    >
                      {dict.containersActionStop}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void onAction('restart')}
                      disabled={busyAction !== null}
                    >
                      {dict.containersActionRestart}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => void onAction('kill')}
                      disabled={!isRunning || busyAction !== null}
                    >
                      {dict.containersActionKill}
                    </button>
                    {composeAvailable ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setUpdateDialogOpen(true)}
                        disabled={busyAction !== null}
                      >
                        {busyAction === 'update' ? dict.containersUpdating : dict.containersActionUpdate}
                      </button>
                    ) : null}
                    {openAppUrl ? (
                      <a
                        className="btn btn-secondary"
                        href={openAppUrl}
                        target="_blank"
                        rel="noreferrer"
                        title={openAppUrl}
                      >
                        {dict.commonOpenApp}
                      </a>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => setRemoveDialogOpen(true)}
                      disabled={busyAction !== null}
                    >
                      {dict.containersActionRemove}
                    </button>
                  </div>

                  <div className="containers-tabs" role="tablist" aria-label={dict.containersTitle}>
                    {(
                      [
                        ['overview', dict.containersTabOverview],
                        ['logs', dict.containersTabLogs],
                        ['config', dict.containersTabConfig],
                        ['terminal', dict.containersTabTerminal],
                      ] as const
                    ).map(([tabId, label]) => (
                      <button
                        key={tabId}
                        type="button"
                        role="tab"
                        aria-selected={activeTab === tabId}
                        className={`containers-tab ${activeTab === tabId ? 'is-active' : ''}`}
                        onClick={() => setActiveTab(tabId)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {activeTab === 'overview' ? (
                    <div className="containers-overview" role="tabpanel">
                      <dl className="ops-facts containers-detail__stats">
                        <div>
                          <dt className="ops-fact__label">{dict.containersOverviewImage}</dt>
                          <dd className="ops-fact__value containers-overview__mono">{selected.image}</dd>
                        </div>
                        <div>
                          <dt className="ops-fact__label">{dict.containersOverviewStatus}</dt>
                          <dd className="ops-fact__value">
                            {dockerStatusWord(dict, selected.status)}
                          </dd>
                        </div>
                        <div>
                          <dt className="ops-fact__label">{dict.containersOverviewCpu}</dt>
                          <dd className="ops-fact__value">
                            {stats ? `${stats.cpu_percent.toFixed(2)}%` : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="ops-fact__label">{dict.containersOverviewMemory}</dt>
                          <dd className="ops-fact__value">
                            {stats
                              ? `${stats.memory_usage_mb.toFixed(1)} / ${stats.memory_limit_mb.toFixed(1)} MB`
                              : '—'}
                          </dd>
                        </div>
                      </dl>

                      <div className="containers-overview__lists">
                        <div>
                          <h3 className="ops-subhead">{dict.containersOverviewPorts}</h3>
                          {publishedPorts.length === 0 ? (
                            <p className="ops-empty">{dict.containersOverviewNoPorts}</p>
                          ) : (
                            <ul className="containers-overview__items">
                              {publishedPorts.map((port) => (
                                <li key={port} className="containers-overview__mono">
                                  {port}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <h3 className="ops-subhead">{dict.containersOverviewMounts}</h3>
                          {selected.raw.mounts.length === 0 ? (
                            <p className="ops-empty">{dict.containersOverviewNoMounts}</p>
                          ) : (
                            <ul className="containers-overview__items">
                              {selected.raw.mounts.map((mount, idx) => {
                                const src =
                                  typeof mount.source === 'string' && mount.source
                                    ? mount.source
                                    : '(volume)';
                                const dst =
                                  typeof mount.destination === 'string' && mount.destination
                                    ? mount.destination
                                    : '/';
                                return (
                                  <li
                                    key={`${src}-${dst}-${idx}`}
                                    className="containers-overview__mono"
                                  >
                                    {src} → {dst}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {activeTab === 'logs' ? (
                    <div role="tabpanel">
                      <ContainerLogsPanel
                        containerId={selectedId}
                        containerName={selected.name}
                        sanitizeDetail={sanitizeDetail}
                        onContainerNotFound={handleLogsNotFound}
                      />
                    </div>
                  ) : null}

                  {activeTab === 'config' ? (
                    <div role="tabpanel">
                      <ContainerConfigPanel
                        composeAvailable={composeAvailable}
                        composePath={composePath}
                        composeText={composeText}
                        envRows={envRows}
                        envNotice={envNotice}
                        dirty={configDirty}
                        savingCompose={savingCompose}
                        savingEnv={savingEnv}
                        applying={applyingChanges}
                        onComposeChange={(val) => {
                          setComposeText(val);
                          setConfigDirty(true);
                        }}
                        onSaveCompose={() => void onSaveCompose()}
                        onApplyChanges={() => void onApplyChanges()}
                        onUpdateEnvRow={updateEnvRow}
                        onToggleEnvMask={toggleEnvMask}
                        onRemoveEnvRow={removeEnvRow}
                        onAddEnvRow={addEnvRow}
                        onSaveEnv={() => void onSaveEnv()}
                      />
                    </div>
                  ) : null}

                  {activeTab === 'terminal' ? (
                    <div className="containers-terminal-panel" role="tabpanel">
                      {!isRunning ? (
                        <p className="ops-empty">{dict.containersTerminalStopped}</p>
                      ) : (
                        <>
                          <div className="containers-terminal-panel__bar">
                            <label className="containers-toggle" htmlFor="terminal-shell-select">
                              {dict.containersTerminalShell}
                              <select
                                id="terminal-shell-select"
                                className="input containers-terminal-panel__select"
                                value={terminalShell}
                                onChange={(e) =>
                                  setTerminalShell(e.target.value as '/bin/sh' | '/bin/bash')
                                }
                              >
                                <option value="/bin/sh">/bin/sh</option>
                                <option value="/bin/bash">/bin/bash</option>
                              </select>
                            </label>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => setTerminalSessionKey((k) => k + 1)}
                            >
                              {dict.containersTerminalReconnect}
                            </button>
                          </div>
                          <ExecTerminal
                            containerId={selectedId}
                            shell={terminalShell}
                            sessionKey={terminalSessionKey}
                          />
                        </>
                      )}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={removeDialogOpen && selected !== null}
        title={selected ? fill(dict.containersRemoveTitle, { name: selected.name }) : ''}
        description={dict.containersRemoveDesc}
        confirmLabel={dict.containersActionRemove}
        cancelLabel={dict.commonCancel}
        danger
        busy={busyAction === 'remove'}
        checkboxLabel={dict.containersRemoveVolumesOpt}
        onConfirm={(removeVols) => void handleConfirmRemove(removeVols)}
        onCancel={() => setRemoveDialogOpen(false)}
      />

      <ConfirmDialog
        open={updateDialogOpen && selected !== null}
        title={selected ? fill(dict.containersUpdateTitle, { name: selected.name }) : ''}
        description={dict.containersUpdateDesc}
        confirmLabel={dict.containersActionUpdate}
        cancelLabel={dict.commonCancel}
        danger={false}
        busy={busyAction === 'update'}
        onConfirm={() => void handleConfirmUpdate()}
        onCancel={() => setUpdateDialogOpen(false)}
      />
    </div>
  );
}
