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

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { fetchAlertConfig, updateAlertConfig } from '../api/metricsApi';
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

export default function AlertConfigPanel() {
  const [expanded, setExpanded] = useState(false);
  const [config, setConfig] = useState<AlertConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<Failure | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<Failure | null>(null);
  const { dict } = useI18n();

  // Load once per expansion while no config and no failure is recorded;
  // clearing the failure (Retry) lets this effect fire again.
  const loadConfig = useCallback(() => {
    setLoading(true);
    fetchAlertConfig()
      .then((loaded) => {
        setConfig(loaded);
        setLoadError(null);
      })
      .catch((err: unknown) => setLoadError(failureOf(err)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (expanded && !config && !loading && !loadError) loadConfig();
  }, [expanded, config, loading, loadError, loadConfig]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!config) return;

    setSaving(true);
    setSaved(false);
    setSaveError(null);

    try {
      const updated = await updateAlertConfig(config);
      setConfig(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: unknown) {
      setSaveError(failureOf(err));
    } finally {
      setSaving(false);
    }
  };

  const handleNumChange = (field: keyof AlertConfig, value: string) => {
    const num = parseInt(value, 10);
    if (!isNaN(num) && config) {
      setConfig({ ...config, [field]: Math.max(0, Math.min(100, num)) });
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
                    value={config.cpu_threshold}
                    onChange={(e) => handleNumChange('cpu_threshold', e.target.value)}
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
                    value={config.ram_threshold}
                    onChange={(e) => handleNumChange('ram_threshold', e.target.value)}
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
                    value={config.disk_threshold}
                    onChange={(e) => handleNumChange('disk_threshold', e.target.value)}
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

              <div className="alert-panel__actions">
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
