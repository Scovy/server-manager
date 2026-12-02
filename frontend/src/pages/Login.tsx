import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { login } from '../api/authApi';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/LanguageProvider';
import AuthLayout from '../layouts/AuthLayout';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { establishSession } = useAuth();
  const { dict } = useI18n();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const totpInputRef = useRef<HTMLInputElement | null>(null);

  const from = (
    location.state as { from?: { pathname?: string; search?: string; hash?: string } } | undefined
  )?.from;
  const redirectTarget = from?.pathname
    ? `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
    : '/dashboard';

  useEffect(() => {
    if (twoFactorRequired) {
      totpInputRef.current?.focus();
    }
  }, [twoFactorRequired]);

  function resetTwoFactorChallenge() {
    if (!twoFactorRequired) return;
    setTwoFactorRequired(false);
    setTotpCode('');
    setNotice('');
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    try {
      const response = await login({
        username: username.trim(),
        password,
        totp_code: twoFactorRequired ? totpCode.trim() : undefined,
      });

      if (response.status === '2fa_required') {
        setTwoFactorRequired(true);
        setNotice(response.message);
        return;
      }

      establishSession(response);
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title={dict.authSignInTitle}
      subtitle={dict.authSignInLead}
      lead="Server operations in the browser, without opening SSH for routine tasks."
      points={[
        dict.navDashboard,
        dict.navContainers,
        dict.navMarketplace,
        dict.navDomains,
        dict.navBackup,
      ]}
      panelMeta="Version 0.1.0 · Self-hosted"
    >
      <form className="auth-form" onSubmit={handleSubmit} id="login-form">
        {error && (
          <div className="notice notice--error" role="alert">
            <span className="notice__stamp notice__stamp--error">{dict.setupErrorStamp}</span>
            {error}
          </div>
        )}
        {notice && !error ? (
          <div className="notice notice--info" role="status">
            <span className="notice__stamp notice__stamp--info">Notice</span>
            {notice}
          </div>
        ) : null}

        <div className="auth-field">
          <label className="label" htmlFor="username">
            {dict.authUsername}
          </label>
          <input
            id="username"
            className="input"
            type="text"
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              resetTwoFactorChallenge();
            }}
            placeholder="admin"
            autoComplete="username"
            autoFocus
            required
          />
        </div>

        <div className="auth-field">
          <label className="label" htmlFor="password">
            {dict.authPassword}
          </label>
          <input
            id="password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              resetTwoFactorChallenge();
            }}
            placeholder="••••••••"
            autoComplete="current-password"
            required
          />
        </div>

        {twoFactorRequired ? (
          <div className="auth-field">
            <label className="label" htmlFor="totp-code">
              {dict.authTotpLabel}
            </label>
            <input
              ref={totpInputRef}
              id="totp-code"
              className="input"
              type="text"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="123456"
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={8}
              required
            />
          </div>
        ) : null}

        <button
          type="submit"
          className="btn btn-primary auth-submit"
          disabled={loading}
          id="login-submit"
        >
          {loading ? (
            <>
              <span className="btn-spinner animate-spin" aria-hidden="true" />
              {twoFactorRequired ? dict.securityVerifying : dict.authSigningIn}
            </>
          ) : twoFactorRequired ? (
            dict.authVerify2faBtn
          ) : (
            dict.authSignInBtn
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
