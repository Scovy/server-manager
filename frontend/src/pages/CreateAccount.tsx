import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { createInitialAdmin } from '../api/authApi';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/LanguageProvider';
import AuthLayout from '../layouts/AuthLayout';

interface CreateAccountProps {
  onCreated: () => Promise<void>;
}

export default function CreateAccount({ onCreated }: CreateAccountProps) {
  const navigate = useNavigate();
  const { establishSession } = useAuth();
  const { dict } = useI18n();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    if (!username.trim()) {
      setError(`${dict.authUsername} is required.`);
      return;
    }
    if (password.length < 8) {
      setError(dict.authPasswordMinError);
      return;
    }
    if (password !== confirmPassword) {
      setError(dict.authPasswordMismatch);
      return;
    }

    setLoading(true);
    try {
      const response = await createInitialAdmin({
        username: username.trim(),
        password,
      });
      await onCreated();
      establishSession(response);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the initial admin account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title={dict.authCreateTitle}
      subtitle={dict.authCreateLead}
      lead={dict.authCreateLead}
      panelMeta="Version 0.1.0 · First-run"
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        {error ? (
          <div className="notice notice--error" role="alert">
            <span className="notice__stamp notice__stamp--error">{dict.setupErrorStamp}</span>
            {error}
          </div>
        ) : null}

        <div className="auth-field">
          <label className="label" htmlFor="create-account-username">
            {dict.authUsername}
          </label>
          <input
            id="create-account-username"
            className="input"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="admin"
            autoComplete="username"
            required
          />
        </div>

        <div className="auth-field">
          <label className="label" htmlFor="create-account-password">
            {dict.authPassword}
          </label>
          <input
            id="create-account-password"
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            required
          />
        </div>

        <div className="auth-field">
          <label className="label" htmlFor="create-account-confirm-password">
            {dict.authConfirmPassword}
          </label>
          <input
            id="create-account-confirm-password"
            className="input"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="new-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>
          {loading ? dict.authCreatingAccount : dict.authCreateBtn}
        </button>
      </form>
    </AuthLayout>
  );
}
