import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { createUser, deleteUser, fetchUsers, updateUser, type UserItem } from '../../api/usersApi';
import ConfirmDialog from '../ConfirmDialog';
import { fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';

interface SecurityUsersCardProps {
  currentUserId: number | undefined;
  onAuditMutated: () => void;
}

export default function SecurityUsersCard({
  currentUserId,
  onAuditMutated,
}: SecurityUsersCardProps) {
  const { dict } = useI18n();

  const [users, setUsers] = useState<UserItem[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'viewer'>('viewer');
  const [creatingUser, setCreatingUser] = useState(false);
  const [userMessage, setUserMessage] = useState('');
  const [userError, setUserError] = useState('');
  const [pendingDeleteUser, setPendingDeleteUser] = useState<UserItem | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      const list = await fetchUsers();
      setUsers(list);
    } catch {
      // Non-critical in isolated unit test environments.
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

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
      onAuditMutated();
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
      onAuditMutated();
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
      onAuditMutated();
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
      onAuditMutated();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to delete user.');
      setPendingDeleteUser(null);
    } finally {
      setDeletingUser(false);
    }
  }

  return (
    <>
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
                  const isSelf = item.id === currentUserId;
                  return (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.username}</strong>
                      </td>
                      <td>
                        <span
                          className={`badge ${item.role === 'admin' ? 'badge-info' : 'badge-warning'}`}
                        >
                          {item.role}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`badge ${item.two_factor_enabled ? 'badge-success' : 'badge-warning'}`}
                        >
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

      <ConfirmDialog
        open={pendingDeleteUser !== null}
        title={
          pendingDeleteUser
            ? fill(dict.securityDeleteUserTitle, { name: pendingDeleteUser.username })
            : ''
        }
        description={dict.securityDeleteUserDesc}
        confirmLabel={dict.commonDelete}
        cancelLabel={dict.commonCancel}
        danger
        busy={deletingUser}
        onConfirm={() => void handleConfirmDeleteUser()}
        onCancel={() => setPendingDeleteUser(null)}
      />
    </>
  );
}
