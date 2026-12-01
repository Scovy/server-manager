import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { login } from '../api/authApi';
import { useAuth } from '../auth/AuthContext';
import AuthLayout from '../layouts/AuthLayout';

/**
 * Login page — authentication entry point.
 *
 * Rendered on the shared municipal AuthLayout: petrol identity panel with
 * composed context beside the sign-in form on paper.
 */
export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const { establishSession } = useAuth();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const redirectTarget = (
    location.state as { from?: { pathname?: string } } | undefined
  )?.from?.pathname ?? '/dashboard';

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
      title="Sign in"
      subtitle="Sign in to manage your server."
      lead="Server operations in the browser, without opening SSH for routine tasks."
      points={[
        'Host metrics and system health at a glance',
        'Docker containers, volumes, and networks',
        'Apps installed from Compose templates',
        'Caddy domain routing and TLS certificates',
        'Backups and restore',
      ]}
      panelMeta="Version 0.1.0 · Self-hosted"
    >
      <form className="auth-form" onSubmit={handleSubmit} id="login-form">
        {error && (
          <div className="notice notice--error" role="alert">
            <span className="notice__stamp notice__stamp--error">Error</span>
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
            Username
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
            Password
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
              Two-Factor Code
            </label>
            <input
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
              {twoFactorRequired ? 'Verifying...' : 'Signing in...'}
            </>
          ) : (
            twoFactorRequired ? 'Verify 2FA' : 'Sign in'
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
