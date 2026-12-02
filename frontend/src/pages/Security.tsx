import { type FormEvent, useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  changePassword,
  disableTwoFactor,
  regenerateRecoveryCodes,
  setupTwoFactor,
  verifyTwoFactor,
} from '../api/authApi';
import { fetchAuditEvents, type AuditEvent } from '../api/auditApi';
import { createUser, deleteUser, fetchUsers, updateUser, type UserItem } from '../api/usersApi';
import { useAuth } from '../auth/AuthContext';
import ConfirmDialog from '../components/ConfirmDialog';
import { fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import { formatDateTime, triggerBlobDownload } from '../utils/format';
import './Security.css';

function formatSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

export default function Security() {
  const { user, establishSession, reloadSession } = useAuth();
  const { dict, locale } = useI18n();

  // 2FA state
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

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');

  // Users management state (admin-only)
  const isAdmin = (user?.role ?? '').toLowerCase() === 'admin';
  const [users, setUsers] = useState<UserItem[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'viewer'>('viewer');
  const [creatingUser, setCreatingUser] = useState(false);
  const [userMessage, setUserMessage] = useState('');
  const [userError, setUserError] = useState('');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<UserItem | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Audit log state
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditFilter, setAuditFilter] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);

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

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const list = await fetchUsers();
      setUsers(list);
    } catch {
      // Non-critical in isolated unit test environments.
    }
  }, [isAdmin]);

  const loadAudit = useCallback(
    async (actionQuery = '') => {
      if (!isAdmin) return;
      setAuditLoading(true);
      try {
        const page = await fetchAuditEvents({ limit: 30, offset: 0, action: actionQuery });
        setAuditEvents(page.items);
        setAuditTotal(page.total);
      } catch {
        // Non-critical in isolated unit test environments.
      } finally {
        setAuditLoading(false);
      }
    },
    [isAdmin],
  );

  useEffect(() => {
    void loadUsers();
    void loadAudit();
  }, [loadUsers, loadAudit]);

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
      void loadAudit(auditFilter);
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
      void loadAudit(auditFilter);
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
    triggerBlobDownload(new Blob([content], { type: 'text/plain;charset=utf-8' }), 'homelab-recovery-codes.txt');
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setPwError('');
    setPwMessage('');
    if (newPassword.length < 8) {
      setPwError(dict.authPasswordMinError);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError(dict.authPasswordMismatch);
      return;
    }
    setChangingPassword(true);
    try {
      const session = await changePassword(currentPassword, newPassword);
      establishSession(session);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwMessage(dict.securityPasswordChanged);
      void loadAudit(auditFilter);
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleCreateUser(event: FormEvent) {
    event.preventDefault();
    setUserError('');
    setUserMessage('');
    if (newUserPassword.length < 8) {
      setUserError(dict.authPasswordMinError);
      return;
    }
    setCreatingUser(true);
    try {
      const created = await createUser({
        username: newUsername.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setNewUsername('');
      setNewUserPassword('');
      setUserMessage(fill(dict.securityUserCreated, { name: created.username }));
      await loadUsers();
      void loadAudit(auditFilter);
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleResetUser2fa(target: UserItem) {
    setUserError('');
    setUserMessage('');
    try {
      await updateUser(target.id, { reset_2fa: true });
      setUserMessage(fill(dict.securityUserUpdated, { name: target.username }));
      await loadUsers();
      void loadAudit(auditFilter);
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to update user.');
    }
  }

  async function handleToggleUserRole(target: UserItem) {
    setUserError('');
    setUserMessage('');
    const nextRole = target.role === 'admin' ? 'viewer' : 'admin';
    try {
      await updateUser(target.id, { role: nextRole });
      setUserMessage(fill(dict.securityUserUpdated, { name: target.username }));
      await loadUsers();
      void loadAudit(auditFilter);
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  }

  async function handleConfirmDeleteUser() {
    if (!pendingDeleteUser) return;
    setDeletingUser(true);
    setUserError('');
    setUserMessage('');
    try {
      await deleteUser(pendingDeleteUser.id);
      setUserMessage(fill(dict.securityUserDeleted, { name: pendingDeleteUser.username }));
      setPendingDeleteUser(null);
      await loadUsers();
      void loadAudit(auditFilter);
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to delete user.');
      setPendingDeleteUser(null);
    } finally {
      setDeletingUser(false);
    }
  }

  return (
    <div className="security-page animate-fade-in">
      <div className="security-page__header">
        <div>
          <h1 className="security-page__title">{dict.securityTitle}</h1>
          <p className="security-page__subtitle">{dict.securitySubtitle}</p>
        </div>
        <span className={`badge ${twoFactorEnabled ? 'badge-success' : 'badge-warning'}`}>
          {twoFactorEnabled ? dict.securityStatusEnabled : dict.securityStatusDisabled}
        </span>
      </div>

      {/* ── Two-Factor Authentication Card ────────────────────────────── */}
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
                  onClick={() => void handleCopy(recoveryCodes.join('\n'), dict.securityRecoveryTitle)}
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

      {/* ── Change Password Card ──────────────────────────────────────── */}
      <section className="security-card card">
        <div className="security-card__header">
          <div>
            <h2>{dict.securityPasswordTitle}</h2>
            <p>{dict.securityPasswordDesc}</p>
          </div>
        </div>

        {pwError ? (
          <div className="notice notice--error" role="alert">
            {pwError}
          </div>
        ) : null}
        {pwMessage ? (
          <div className="notice notice--success" role="status">
            {pwMessage}
          </div>
        ) : null}

        <form className="security-inline-form" onSubmit={(e) => void handleChangePassword(e)}>
          <div className="security-form__field">
            <label className="label" htmlFor="current-password">
              {dict.securityCurrentPassword}
            </label>
            <input
              id="current-password"
              className="input"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="security-form__field">
            <label className="label" htmlFor="new-password">
              {dict.securityNewPassword}
            </label>
            <input
              id="new-password"
              className="input"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div className="security-form__field">
            <label className="label" htmlFor="confirm-new-password">
              {dict.securityConfirmNewPassword}
            </label>
            <input
              id="confirm-new-password"
              className="input"
              type="password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div className="security-inline-form__submit">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={changingPassword || !currentPassword || !newPassword || !confirmNewPassword}
            >
              {changingPassword ? dict.commonSaving : dict.securityChangePasswordBtn}
            </button>
          </div>
        </form>
      </section>

      {/* ── Users Management Card (Admin) ─────────────────────────────── */}
      {isAdmin ? (
        <section className="security-card card">
          <div className="security-card__header">
            <div>
              <h2>{dict.securityUsersTitle}</h2>
              <p>{dict.securityUsersDesc}</p>
            </div>
          </div>

          {userError ? (
            <div className="notice notice--error" role="alert">
              {userError}
            </div>
          ) : null}
          {userMessage ? (
            <div className="notice notice--success" role="status">
              {userMessage}
            </div>
          ) : null}

          <form className="security-inline-form" onSubmit={(e) => void handleCreateUser(e)}>
            <div className="security-form__field">
              <label className="label" htmlFor="new-user-username">
                {dict.authUsername}
              </label>
              <input
                id="new-user-username"
                className="input"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                required
                minLength={2}
              />
            </div>
            <div className="security-form__field">
              <label className="label" htmlFor="new-user-password">
                {dict.authPassword}
              </label>
              <input
                id="new-user-password"
                className="input"
                type="password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>
            <div className="security-form__field">
              <label className="label" htmlFor="new-user-role">
                {dict.securityRoleLabel}
              </label>
              <select
                id="new-user-role"
                className="input"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'viewer')}
              >
                <option value="admin">admin</option>
                <option value="viewer">viewer</option>
              </select>
            </div>
            <div className="security-inline-form__submit">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={creatingUser || !newUsername.trim() || newUserPassword.length < 8}
              >
                {dict.securityAddUserBtn}
              </button>
            </div>
          </form>

          {users.length > 0 ? (
            <div className="ops-scroll" role="region" aria-label={dict.securityUsersTitle} tabIndex={0}>
              <table className="ops-table">
                <thead>
                  <tr>
                    <th scope="col">{dict.authUsername}</th>
                    <th scope="col">{dict.securityRoleLabel}</th>
                    <th scope="col">2FA</th>
                    <th scope="col">{dict.storageColActions}</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((item) => {
                    const isSelf = item.id === user?.id;
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.username}</strong>
                        </td>
                        <td>
                          <span className={`badge ${item.role === 'admin' ? 'badge-info' : 'badge-warning'}`}>
                            {item.role}
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${item.two_factor_enabled ? 'badge-success' : 'badge-warning'}`}>
                            {item.two_factor_enabled
                              ? dict.securityStatusEnabled
                              : dict.securityStatusDisabled}
                          </span>
                        </td>
                        <td>
                          <div className="security-setup__actions">
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={isSelf}
                              onClick={() => void handleToggleUserRole(item)}
                            >
                              {item.role === 'admin' ? 'viewer' : 'admin'}
                            </button>
                            {item.two_factor_enabled ? (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => void handleResetUser2fa(item)}
                              >
                                {dict.securityReset2faBtn}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className={`btn ${isSelf ? 'btn-secondary' : 'btn-danger'}`}
                              disabled={isSelf}
                              onClick={() => setPendingDeleteUser(item)}
                            >
                              {dict.commonDelete}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* ── Activity / Audit Log Card (Admin) ─────────────────────────── */}
      {isAdmin ? (
        <section id="audit" className="security-card card">
          <div className="security-card__header">
            <div>
              <h2>{dict.auditTitle}</h2>
              <p>{dict.auditDesc}</p>
            </div>
            <div className="security-setup__actions">
              <input
                className="input security-audit__filter"
                value={auditFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setAuditFilter(val);
                  void loadAudit(val);
                }}
                placeholder={dict.auditFilterPlaceholder}
                aria-label={dict.auditFilterPlaceholder}
              />
              <button
                type="button"
                className="btn btn-secondary"
                disabled={auditLoading}
                onClick={() => void loadAudit(auditFilter)}
              >
                {auditLoading ? dict.commonRefreshing : dict.commonRefresh}
              </button>
            </div>
          </div>

          {auditEvents.length === 0 ? (
            <p className="ops-empty">{dict.auditEmpty}</p>
          ) : (
            <>
              <div className="ops-scroll" role="region" aria-label={dict.auditTitle} tabIndex={0}>
                <table className="ops-table">
                  <thead>
                    <tr>
                      <th scope="col">{dict.auditColTime}</th>
                      <th scope="col">{dict.auditColUser}</th>
                      <th scope="col">{dict.auditColAction}</th>
                      <th scope="col">{dict.auditColTarget}</th>
                      <th scope="col">{dict.auditColIp}</th>
                      <th scope="col">{dict.auditColResult}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td>{formatDateTime(ev.timestamp, locale)}</td>
                        <td>{ev.username}</td>
                        <td className="security-audit__mono">{ev.action}</td>
                        <td className="security-audit__mono">{ev.target ?? '—'}</td>
                        <td className="security-audit__mono">{ev.ip_address ?? '—'}</td>
                        <td>
                          <span className={`badge ${ev.success ? 'badge-success' : 'badge-danger'}`}>
                            {ev.success ? dict.auditSuccess : dict.auditFailed}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="ops-section__hint">
                {auditEvents.length} / {auditTotal}
              </p>
            </>
          )}
        </section>
      ) : null}

      <ConfirmDialog
        open={pendingDeleteUser !== null}
        title={pendingDeleteUser ? fill(dict.securityDeleteUserTitle, { name: pendingDeleteUser.username }) : ''}
        description={dict.securityDeleteUserDesc}
        confirmLabel={dict.commonDelete}
        cancelLabel={dict.commonCancel}
        danger
        busy={deletingUser}
        onConfirm={() => void handleConfirmDeleteUser()}
        onCancel={() => setPendingDeleteUser(null)}
      />
    </div>
  );
}
