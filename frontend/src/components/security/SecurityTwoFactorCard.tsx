import { type FormEvent, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  disableTwoFactor,
  regenerateRecoveryCodes,
  setupTwoFactor,
  verifyTwoFactor,
} from '../../api/authApi';
import { useAuth } from '../../auth/AuthContext';
import { fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import { triggerBlobDownload } from '../../utils/format';

interface SecurityTwoFactorCardProps {
  onAuditMutated: () => void;
}

function formatSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

export default function SecurityTwoFactorCard({ onAuditMutated }: SecurityTwoFactorCardProps) {
  const { user, establishSession, reloadSession } = useAuth();
  const { dict } = useI18n();

  const [setupSecret, setSetupSecret] = useState('');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [qrCodeSrc, setQrCodeSrc] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [manage2faPassword, setManage2faPassword] = useState('');
  const [manage2faCode, setManage2faCode] = useState('');
  const [loadingSetup, setLoadingSetup] = useState(false);
  const [loadingVerify, setLoadingVerify] = useState(false);
  const [loadingManage2fa, setLoadingManage2fa] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const twoFactorEnabled = Boolean(user?.two_factor_enabled);

  useEffect(() => {
    let cancelled = false;
    async function generateQrCode() {
      if (!otpauthUri) {
        setQrCodeSrc('');
        return;
      }
      try {
        const nextQrCodeSrc = await QRCode.toDataURL(otpauthUri, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 220,
          color: { dark: '#172d35', light: '#ffffff' },
        });
        if (!cancelled) setQrCodeSrc(nextQrCodeSrc);
      } catch {
        if (!cancelled) setQrCodeSrc('');
      }
    }
    void generateQrCode();
    return () => {
      cancelled = true;
    };
  }, [otpauthUri]);

  async function handleStartSetup() {
    setLoadingSetup(true);
    setError('');
    setMessage('');
    try {
      const payload = await setupTwoFactor();
      setSetupSecret(payload.secret);
      setOtpauthUri(payload.otpauth_uri);
      setCode('');
      setMessage(dict.securitySetupReadyNotice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start 2FA setup.');
    } finally {
      setLoadingSetup(false);
    }
  }

  function handleCancelSetup() {
    setSetupSecret('');
    setOtpauthUri('');
    setQrCodeSrc('');
    setCode('');
    setMessage('');
    setError('');
  }

  async function handleCopy(value: string, label: string) {
    setError('');
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is not available in this browser.');
      }
      await navigator.clipboard.writeText(value);
      setMessage(fill(dict.securityCopiedNotice, { label }));
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to copy ${label.toLowerCase()}.`);
    }
  }

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (!code.trim() || (!twoFactorEnabled && !setupSecret)) return;

    setLoadingVerify(true);
    setError('');
    setMessage('');
    try {
      const payload = await verifyTwoFactor(code.trim());
      if (payload.access_token && payload.token_type && payload.expires_in && payload.user) {
        establishSession({
          status: 'ok',
          access_token: payload.access_token,
          token_type: payload.token_type,
          expires_in: payload.expires_in,
          user: payload.user,
        });
      } else if (payload.status === 'enabled') {
        await reloadSession();
      }

      setCode('');
      if (payload.status === 'enabled') {
        setMessage(dict.securityEnabledNotice);
        if (payload.recovery_codes?.length) {
          setRecoveryCodes(payload.recovery_codes);
        }
        setSetupSecret('');
        setOtpauthUri('');
        setQrCodeSrc('');
      } else {
        setMessage(dict.securityVerifiedNotice);
      }
      onAuditMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify two-factor code.');
    } finally {
      setLoadingVerify(false);
    }
  }

  async function handleDisable2fa() {
    if (!manage2faPassword || !manage2faCode.trim()) return;
    setLoadingManage2fa(true);
    setError('');
    setMessage('');
    try {
      const session = await disableTwoFactor(manage2faPassword, manage2faCode.trim());
      establishSession(session);
      setRecoveryCodes([]);
      setManage2faPassword('');
      setManage2faCode('');
      setMessage(dict.securityDisabledNotice);
      onAuditMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable 2FA.');
    } finally {
      setLoadingManage2fa(false);
    }
  }

  async function handleRegenerateCodes() {
    if (!manage2faPassword || !manage2faCode.trim()) return;
    setLoadingManage2fa(true);
    setError('');
    setMessage('');
    try {
      const nextCodes = await regenerateRecoveryCodes(manage2faPassword, manage2faCode.trim());
      setRecoveryCodes(nextCodes);
      setManage2faPassword('');
      setManage2faCode('');
      await reloadSession();
      setMessage(dict.securityRecoveryTitle);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate recovery codes.');
    } finally {
      setLoadingManage2fa(false);
    }
  }

  function handleDownloadRecoveryCodes() {
    const content = `Homelab Dashboard 2FA Recovery Codes (${user?.username ?? 'admin'})\n\n${recoveryCodes.join('\n')}\n`;
    triggerBlobDownload(
      new Blob([content], { type: 'text/plain;charset=utf-8' }),
      'homelab-recovery-codes.txt',
    );
  }

  return (
    <section className="security-card card">
      <div className="security-card__header">
        <div>
          <h2>{dict.security2faTitle}</h2>
          <p>{twoFactorEnabled ? dict.securityEnabledDesc : dict.securityDisabledDesc}</p>
        </div>
        {!twoFactorEnabled ? (
          <div className="security-setup__actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleStartSetup()}
              disabled={loadingSetup}
            >
              {loadingSetup
                ? dict.securityGenerating
                : setupSecret
                  ? dict.securityRegenerateSecret
                  : dict.securityGenerateSecret}
            </button>
            {setupSecret ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCancelSetup}
                disabled={loadingSetup || loadingVerify}
              >
                {dict.commonCancel}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="notice notice--error" role="alert">
          <span className="notice__stamp notice__stamp--error">{dict.setupErrorStamp}</span>
          {error}
        </div>
      ) : null}

      {message && !error ? (
        <div className="notice notice--success" role="status">
          <span className="notice__stamp notice__stamp--success">{dict.setupSuccessStamp}</span>
          {message}
        </div>
      ) : null}

      {recoveryCodes.length > 0 ? (
        <div className="security-recovery" role="region" aria-label={dict.securityRecoveryTitle}>
          <div className="security-recovery__head">
            <h3>{dict.securityRecoveryTitle}</h3>
            <div className="security-setup__actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() =>
                  void handleCopy(recoveryCodes.join('\n'), dict.securityRecoveryTitle)
                }
              >
                {dict.securityRecoveryCopyAll}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleDownloadRecoveryCodes}
              >
                {dict.securityRecoveryDownload}
              </button>
            </div>
          </div>
          <p className="ops-section__hint">{dict.securityRecoveryNotice}</p>
          <div className="security-recovery__grid">
            {recoveryCodes.map((rc) => (
              <code key={rc} className="security-recovery__code">
                {rc}
              </code>
            ))}
          </div>
        </div>
      ) : null}

      <div className="security-card__grid">
        <div className="security-panel">
          <h3>{dict.securityStatusTitle}</h3>
          <p>{twoFactorEnabled ? dict.securityEnabledDesc : dict.securityDisabledDesc}</p>
          {twoFactorEnabled && typeof user?.recovery_codes_remaining === 'number' ? (
            <p className="ops-section__hint">
              {fill(dict.securityRecoveryRemaining, { count: user.recovery_codes_remaining })}
            </p>
          ) : null}
          <ul className="security-steps">
            <li>{dict.securityStepApps}</li>
            <li>{dict.securityStepPending}</li>
          </ul>
        </div>

        <div className="security-panel">
          <h3>{twoFactorEnabled ? dict.securityVerifyTitle : dict.securityCompleteSetupTitle}</h3>
          {!twoFactorEnabled && !setupSecret ? (
            <p className="security-panel__empty">{dict.securityEmptyPrompt}</p>
          ) : null}

          {!twoFactorEnabled && setupSecret ? (
            <div className="security-setup">
              <div className="security-setup__block">
                <span className="label">{dict.securityScanLead}</span>
                <div className="security-qr">
                  {qrCodeSrc ? (
                    <img className="security-qr__image" src={qrCodeSrc} alt={dict.securityQrAlt} />
                  ) : (
                    <div className="security-qr__fallback">{dict.securityQrFallback}</div>
                  )}
                </div>
              </div>

              <div className="security-setup__block">
                <label className="label" htmlFor="security-secret">
                  {dict.securitySecretLabel}
                </label>
                <div className="security-setup__value" id="security-secret">
                  {formatSecret(setupSecret)}
                </div>
                <div className="security-setup__actions">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void handleCopy(setupSecret, dict.securitySecretLabel)}
                  >
                    {dict.securityCopySecret}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void handleCopy(otpauthUri, dict.securityUriLabel)}
                  >
                    {dict.securityCopyUri}
                  </button>
                </div>
              </div>

              <div className="security-setup__block">
                <span className="label">{dict.securityUriLabel}</span>
                <a className="security-setup__link" href={otpauthUri}>
                  {otpauthUri}
                </a>
              </div>
            </div>
          ) : null}

          <form className="security-form" onSubmit={(e) => void handleVerify(e)}>
            <div className="security-form__field">
              <label className="label" htmlFor="security-code">
                {dict.securityVerifyLabel}
              </label>
              <input
                id="security-code"
                className="input"
                type="text"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="123456"
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={8}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={loadingVerify || (!twoFactorEnabled && !setupSecret) || !code.trim()}
            >
              {loadingVerify
                ? dict.securityVerifying
                : twoFactorEnabled
                  ? dict.securityVerifyCodeBtn
                  : dict.securityEnableBtn}
            </button>
          </form>

          {twoFactorEnabled ? (
            <div className="security-form">
              <h3>{dict.securityDisable2faTitle}</h3>
              <div className="security-form__field">
                <label className="label" htmlFor="manage-2fa-password">
                  {dict.securityCurrentPassword}
                </label>
                <input
                  id="manage-2fa-password"
                  className="input"
                  type="password"
                  value={manage2faPassword}
                  onChange={(e) => setManage2faPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>
              <div className="security-form__field">
                <label className="label" htmlFor="manage-2fa-code">
                  {dict.securityVerifyLabel}
                </label>
                <input
                  id="manage-2fa-code"
                  className="input"
                  type="text"
                  value={manage2faCode}
                  onChange={(e) => setManage2faCode(e.target.value)}
                  placeholder="123456 / XXXX-XXXX"
                />
              </div>
              <div className="security-setup__actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingManage2fa || !manage2faPassword || !manage2faCode.trim()}
                  onClick={() => void handleRegenerateCodes()}
                >
                  {dict.securityRegenerateCodesBtn}
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={loadingManage2fa || !manage2faPassword || !manage2faCode.trim()}
                  onClick={() => void handleDisable2fa()}
                >
                  {dict.securityDisable2faBtn}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
