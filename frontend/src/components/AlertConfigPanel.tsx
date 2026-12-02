/**
 * AlertConfigPanel — Form to configure system alert thresholds.
 *
 * Fetches current config on expansion, allows editing CPU/RAM/Disk limits
 * and webhook URL, and saves via PUT /api/metrics/alerts.
 *
 * Message state stays semantic — success is a boolean, errors keep the
 * backend's own text separately — so every message renders from the
 * active dictionary and survives a mid-session language change. Backend
 * texts are API payloads: never translated, shown as an English-language
 * diagnostic (lang="en") next to the localized statement, and a failed
 * load is stated with a Retry instead of an eternal "Loading".
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { fetchAlertConfig, sendTestWebhook, updateAlertConfig } from '../api/metricsApi';
import type { AlertConfig } from '../types/metrics';
import { useI18n } from '../i18n/LanguageProvider';
import './AlertConfigPanel.css';

/** Failure state — the backend's own message, kept raw for diagnostics. */
interface Failure {
  backend: string | null;
}

function failureOf(err: unknown): Failure {
  return { backend: err instanceof Error ? err.message : null };
}

type ThresholdKey = 'cpu_threshold' | 'ram_threshold' | 'disk_threshold';

export default function AlertConfigPanel({ initialExpanded = false }: { initialExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(initialExpanded);
  const [config, setConfig] = useState<AlertConfig | null>(null);
  const [drafts, setDrafts] = useState<Record<ThresholdKey, string>>({
    cpu_threshold: '',
    ram_threshold: '',
    disk_threshold: '',
  });
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<Failure | null>(null);
  const [testing, setTesting] = useState(false);
  const [testSuccess, setTestSuccess] = useState(false);
  const [testError, setTestError] = useState<Failure | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { dict } = useI18n();

  useEffect(() => {
    if (initialExpanded) setExpanded(true);
  }, [initialExpanded]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  const syncDrafts = (loaded: AlertConfig) => {
    setDrafts({
      cpu_threshold: String(loaded.cpu_threshold),
      ram_threshold: String(loaded.ram_threshold),
      disk_threshold: String(loaded.disk_threshold),
    });
  };

  // Load once per expansion while no config and no failure is recorded;
  // clearing the failure (Retry) lets this effect fire again.
  const loadConfig = useCallback(() => {
    setLoading(true);
    fetchAlertConfig()
      .then((loaded) => {
        setConfig(loaded);
        syncDrafts(loaded);
        setLoadError(null);
      })
      .catch((err: unknown) => setLoadError(failureOf(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (expanded && !config && !loading && !loadError) loadConfig();
  }, [expanded, config, loading, loadError, loadConfig]);

  const clampThreshold = (raw: string, fallback: number): number => {
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) return fallback;
    return Math.max(1, Math.min(100, parsed));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!config) return;

    const payload: AlertConfig = {
      ...config,
      cpu_threshold: clampThreshold(drafts.cpu_threshold, config.cpu_threshold),
      ram_threshold: clampThreshold(drafts.ram_threshold, config.ram_threshold),
      disk_threshold: clampThreshold(drafts.disk_threshold, config.disk_threshold),
    };

    setSaving(true);
    setSaved(false);
    setSaveError(null);

    try {
      const updated = await updateAlertConfig(payload);
      setConfig(updated);
      syncDrafts(updated);
      setSaved(true);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSaved(false), 3000);
    } catch (err: unknown) {
      setSaveError(failureOf(err));
    } finally {
      setSaving(false);
    }
  };

  const handleNumChange = (field: ThresholdKey, value: string) => {
    setDrafts((prev) => ({ ...prev, [field]: value }));
    const num = parseInt(value, 10);
    if (!Number.isNaN(num) && config) {
      setConfig({ ...config, [field]: Math.max(1, Math.min(100, num)) });
    }
  };

  const handleNumBlur = (field: ThresholdKey) => {
    if (!config) return;
    const clamped = clampThreshold(drafts[field], config[field]);
    setConfig({ ...config, [field]: clamped });
    setDrafts((prev) => ({ ...prev, [field]: String(clamped) }));
  };

  const handleTestWebhook = async () => {
    if (!config?.webhook_url.trim()) return;
    setTesting(true);
    setTestSuccess(false);
    setTestError(null);
    try {
      await sendTestWebhook(config.webhook_url.trim());
      setTestSuccess(true);
    } catch (err: unknown) {
      setTestError(failureOf(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <article className="card alert-panel" id="alerts">
      <div className="alert-panel__header" onClick={() => setExpanded(!expanded)}>
        <div className="alert-panel__title-group">
          <h3 className="alert-panel__title" tabIndex={-1}>{dict.alertTitle}</h3>
        </div>
        <button
          type="button"
          className="btn btn-secondary alert-panel__toggle"
          aria-expanded={expanded}
        >
          {expanded ? dict.alertCollapse : dict.alertConfigure}
        </button>
      </div>

      {expanded && (
        <div className="alert-panel__content animate-fade-in">
          {!config ? (
            loadError !== null ? (
              <div className="alert-panel__msg error" role="alert">
                <p>
                  <span>{dict.alertLoadFailed}</span>
                  {loadError.backend && (
                    <>
                      {' · '}
                      <span lang="en">{loadError.backend}</span>
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className="btn btn-secondary alert-panel__retry"
                  onClick={() => setLoadError(null)}
                >
                  {dict.dashRetry}
                </button>
              </div>
            ) : (
              <div className="alert-panel__loading">{dict.alertLoading}</div>
            )
          ) : (
            <form onSubmit={handleSubmit} className="alert-panel__form">
              {saveError !== null && (
                <div className="alert-panel__msg error" role="alert">
                  <span>{dict.alertSaveFailed}</span>
                  {saveError.backend && (
                    <>
                      {' · '}
                      <span lang="en">{saveError.backend}</span>
                    </>
                  )}
                </div>
              )}
              {saved && <div className="alert-panel__msg success" role="status">{dict.alertSaved}</div>}
              {testSuccess && (
                <div className="alert-panel__msg success" role="status">
                  {dict.alertTestSuccess}
                </div>
              )}
              {testError !== null && (
                <div className="alert-panel__msg error" role="alert">
                  <span>{testError.backend || dict.alertSaveFailed}</span>
                </div>
              )}

              <p className="alert-panel__help">
                {dict.alertHelp}
              </p>

              <div className="alert-panel__row">
                <div className="alert-panel__field">
                  <label htmlFor="cpu_threshold" className="label">{dict.alertCpu}</label>
                  <input
                    id="cpu_threshold"
                    type="number"
                    className="input"
                    min="1"
                    max="100"
                    value={drafts.cpu_threshold}
                    onChange={(e) => handleNumChange('cpu_threshold', e.target.value)}
                    onBlur={() => handleNumBlur('cpu_threshold')}
                  />
                </div>
                <div className="alert-panel__field">
                  <label htmlFor="ram_threshold" className="label">{dict.alertRam}</label>
                  <input
                    id="ram_threshold"
                    type="number"
                    className="input"
                    min="1"
                    max="100"
                    value={drafts.ram_threshold}
                    onChange={(e) => handleNumChange('ram_threshold', e.target.value)}
                    onBlur={() => handleNumBlur('ram_threshold')}
                  />
                </div>
                <div className="alert-panel__field">
                  <label htmlFor="disk_threshold" className="label">{dict.alertDisk}</label>
                  <input
                    id="disk_threshold"
                    type="number"
                    className="input"
                    min="1"
                    max="100"
                    value={drafts.disk_threshold}
                    onChange={(e) => handleNumChange('disk_threshold', e.target.value)}
                    onBlur={() => handleNumBlur('disk_threshold')}
                  />
                </div>
              </div>

              <div className="alert-panel__field full-width">
                <label htmlFor="webhook_url" className="label">
                  {dict.alertWebhook}
                </label>
                <input
                  id="webhook_url"
                  type="url"
                  className="input"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={config.webhook_url}
                  onChange={(e) => setConfig({ ...config, webhook_url: e.target.value })}
                />
              </div>

              <label className="alert-panel__checkbox">
                <input
                  type="checkbox"
                  checked={Boolean(config.container_alerts_enabled)}
                  onChange={(e) =>
                    setConfig({ ...config, container_alerts_enabled: e.target.checked })
                  }
                />
                <span>{dict.alertContainerAlerts}</span>
              </label>

              <div className="alert-panel__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={testing || !config.webhook_url.trim()}
                  onClick={() => void handleTestWebhook()}
                >
                  {testing ? dict.alertTesting : dict.alertTestBtn}
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? dict.alertSaving : dict.alertSave}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
}
