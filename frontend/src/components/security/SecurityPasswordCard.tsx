import { type FormEvent, useState } from 'react';
import { changePassword } from '../../api/authApi';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/LanguageProvider';

interface SecurityPasswordCardProps {
  onAuditMutated: () => void;
}

export default function SecurityPasswordCard({ onAuditMutated }: SecurityPasswordCardProps) {
  const { establishSession } = useAuth();
  const { dict } = useI18n();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');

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
      onAuditMutated();
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  }

  return (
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
  );
}
