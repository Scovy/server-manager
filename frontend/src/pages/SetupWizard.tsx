import { useMemo, useState, type FormEvent } from 'react';
import { preflightSetup, initializeSetup } from '../api/setupApi';
import { useI18n } from '../i18n/LanguageProvider';
import { langNames, langs } from '../i18n/dictionary';
import type { Lang } from '../i18n/dictionary';
import type { SetupPreflightResult, SetupRequest } from '../types/setup';
import './SetupWizard.css';

interface SetupWizardProps {
  onInitialized: () => Promise<void>;
}

const defaultPreflight: SetupPreflightResult = {
  valid: false,
  errors: [],
  warnings: [],
  checks: [],
};

function isIpOrLocalDomain(value: string): boolean {
  const domain = value.trim().toLowerCase();
  if (!domain) return true;
  if (domain === 'localhost' || domain === '127.0.0.1') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain)) return true;
  return domain.endsWith('.local') || domain.endsWith('.home.arpa') || domain.endsWith('.localhost');
}

export default function SetupWizard({ onInitialized }: SetupWizardProps) {
  const { lang, dict, setLang } = useI18n();
  const initialDomain = window.location.hostname || 'localhost';
  const defaultOrigin = window.location.origin || 'http://localhost:3000';
  const [domain, setDomain] = useState(initialDomain);
  const [acmeEmail, setAcmeEmail] = useState('');
  const [enableHttps, setEnableHttps] = useState(true);
  const [useStaging, setUseStaging] = useState(false);
  const [corsOrigins, setCorsOrigins] = useState(defaultOrigin);
  const [preflight, setPreflight] = useState<SetupPreflightResult>(defaultPreflight);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'warning'>('success');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);

  const issuesSummary = useMemo(() => {
    if (!preflight.errors.length && !preflight.warnings.length) return '';
    return `Errors: ${preflight.errors.length}, Warnings: ${preflight.warnings.length}`;
  }, [preflight.errors.length, preflight.warnings.length]);
  const localDomain = isIpOrLocalDomain(domain);

  function buildPayload(): SetupRequest {
    return {
      domain,
      acme_email: acmeEmail,
      enable_https: enableHttps,
      use_staging_acme: useStaging,
      cors_origins: corsOrigins
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    };
  }

  async function runPreflight() {
    setError('');
    setMessage('');
    setRunning(true);
    try {
      const result = await preflightSetup(buildPayload());
      setPreflight(result);
      setMessageTone(result.valid ? 'success' : 'warning');
      setMessage(result.valid ? dict.setupPreflightPassed : dict.setupPreflightIssues);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preflight failed');
    } finally {
      setRunning(false);
    }
  }

  async function runInitialize(event?: FormEvent) {
    event?.preventDefault();
    setError('');
    setMessage('');
    setSaving(true);
    try {
      const result = await initializeSetup(buildPayload());
      setPreflight(result.preflight);
      setMessageTone('success');
      setMessage(result.message);
      await onInitialized();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Initialization failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="setup-page">
      <div className="setup-bulletin">
        <header
          className="setup-masthead"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}
        >
          <div>
            <h1 className="setup-masthead__title">{dict.setupTitle}</h1>
            <p className="setup-masthead__subtitle">{dict.setupLead}</p>
          </div>
          <select
            aria-label={dict.navLanguage}
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
            style={{
              background: 'transparent',
              color: 'inherit',
              border: '1px solid rgba(255,255,255,0.4)',
              borderRadius: '6px',
              padding: '0.3rem 0.5rem',
              fontSize: '0.85rem',
              cursor: 'pointer',
            }}
          >
            {langs.map((l) => (
              <option key={l} value={l} style={{ color: '#111' }}>
                {langNames[l]}
              </option>
            ))}
          </select>
        </header>

        <form className="setup-sheet" onSubmit={(e) => void runInitialize(e)}>
          {error ? (
            <div className="notice notice--error" role="alert">
              <span className="notice__stamp notice__stamp--error">{dict.setupErrorStamp}</span>
              {error}
            </div>
          ) : null}
          {message ? (
            <div
              className={`notice ${messageTone === 'success' ? 'notice--success' : 'notice--warning'}`}
              role="status"
            >
              <span
                className={`notice__stamp ${messageTone === 'success' ? 'notice__stamp--success' : 'notice__stamp--warning'}`}
              >
                {messageTone === 'success' ? dict.setupSuccessStamp : dict.setupWarningStamp}
              </span>
              {message}
            </div>
          ) : null}
          {localDomain && enableHttps ? (
            <div className="notice notice--warning" role="note">
              <span className="notice__stamp notice__stamp--warning">{dict.setupWarningStamp}</span>
              Local/IP address detected. HTTPS will use Caddy&apos;s local certificate authority.
            </div>
          ) : null}

          <div className="setup-grid">
            <label>
              {dict.setupDomainLabel}
              <input
                className="input"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder={dict.setupDomainPlaceholder}
                required
              />
            </label>

            <label>
              {dict.setupEmailLabel}
              <input
                className="input"
                type="email"
                value={acmeEmail}
                onChange={(e) => setAcmeEmail(e.target.value)}
                placeholder="admin@example.com"
                required
              />
            </label>

            <label className="setup-checkbox">
              <input
                type="checkbox"
                checked={enableHttps}
                onChange={(e) => setEnableHttps(e.target.checked)}
              />
              {dict.setupEnableHttps}
            </label>

            <label className="setup-checkbox">
              <input
                type="checkbox"
                checked={useStaging}
                onChange={(e) => setUseStaging(e.target.checked)}
                disabled={!enableHttps}
              />
              {dict.setupUseStaging}
            </label>

            <label className="setup-full">
              {dict.setupCorsLabel}
              <textarea
                className="input setup-cors"
                value={corsOrigins}
                onChange={(e) => setCorsOrigins(e.target.value)}
              />
            </label>
          </div>

          <div className="setup-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void runPreflight()}
              disabled={running || saving}
            >
              {running ? dict.setupRunningPreflight : dict.setupRunPreflight}
            </button>
            <button type="submit" className="btn btn-primary" disabled={running || saving}>
              {saving ? dict.setupInitializing : dict.setupInitialize}
            </button>
          </div>

          <hr className="setup-rule" />

          <div className="setup-results">
            <div className="setup-results__summary">
              <h2>Preflight Results</h2>
              <span className="badge badge-info">{issuesSummary || 'No checks run yet'}</span>
            </div>

            {preflight.errors.length > 0 ? (
              <div className="setup-results__block setup-results__block--error">
                <h3>Errors</h3>
                <ul>
                  {preflight.errors.map((issue) => (
                    <li key={`${issue.code}-${issue.message}`}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {preflight.warnings.length > 0 ? (
              <div className="setup-results__block setup-results__block--warn">
                <h3>Warnings</h3>
                <ul>
                  {preflight.warnings.map((issue) => (
                    <li key={`${issue.code}-${issue.message}`}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {preflight.checks.length > 0 ? (
              <div className="setup-checks">
                {preflight.checks.map((check) => (
                  <div className="setup-checks__item" key={check.name}>
                    <span
                      className={`badge ${
                        check.status === 'pass'
                          ? 'badge-success'
                          : check.status === 'warn'
                            ? 'badge-warning'
                            : 'badge-danger'
                      }`}
                    >
                      {check.status}
                    </span>
                    <span>{check.message}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </form>

        <footer className="setup-issuing">Homelab Dashboard · Version 0.1.0</footer>
      </div>
    </div>
  );
}
