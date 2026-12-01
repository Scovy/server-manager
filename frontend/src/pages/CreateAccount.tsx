import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { createInitialAdmin } from '../api/authApi';
import { useAuth } from '../auth/AuthContext';
import AuthLayout from '../layouts/AuthLayout';

interface CreateAccountProps {
  onCreated: () => Promise<void>;
}

/**
 * CreateAccount — first-run administrator creation.
 *
 * Rendered on the shared municipal AuthLayout with onboarding context in the
 * identity panel. Validation and API behavior are unchanged.
 */
export default function CreateAccount({ onCreated }: CreateAccountProps) {
  const navigate = useNavigate();
  const { establishSession } = useAuth();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    if (!username.trim()) {
      setError('Username is required.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const response = await createInitialAdmin({
        username: username.trim(),
        password,
      });
      establishSession(response);
      await onCreated();
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the initial admin account.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Create Admin Account"
      subtitle="Setup is complete. Create the first administrator account to finish onboarding."
      lead="You are creating the first administrator account for this deployment."
      points={[
        'The first account holds full administrative rights',
        'Once created, the dashboard is ready for sign-in',
        'Two-factor authentication can be enabled from the Security page',
      ]}
      panelMeta="Version 0.1.0 · First-run"
      formMeta={<span className="badge badge-info">First-run onboarding</span>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        {error ? (
          <div className="notice notice--error" role="alert">
            <span className="notice__stamp notice__stamp--error">Error</span>
            {error}
          </div>
        ) : null}

        <div className="auth-field">
          <label className="label" htmlFor="create-account-username">
            Username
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
            Password
          </label>
          <input
            id="create-account-password"
            className="input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Use a strong password"
            autoComplete="new-password"
            required
          />
        </div>

        <div className="auth-field">
          <label className="label" htmlFor="create-account-confirm-password">
            Confirm Password
          </label>
          <input
            id="create-account-confirm-password"
            className="input"
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Repeat the password"
            autoComplete="new-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>
          {loading ? 'Creating account...' : 'Create Admin Account'}
        </button>
      </form>
    </AuthLayout>
  );
}
