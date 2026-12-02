import { useCallback, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import SecurityAuditCard from '../components/security/SecurityAuditCard';
import SecurityPasswordCard from '../components/security/SecurityPasswordCard';
import SecurityTwoFactorCard from '../components/security/SecurityTwoFactorCard';
import SecurityUsersCard from '../components/security/SecurityUsersCard';
import { useI18n } from '../i18n/LanguageProvider';
import './Security.css';

export default function Security() {
  const { user } = useAuth();
  const { dict } = useI18n();
  const [auditRefreshToken, setAuditRefreshToken] = useState(0);

  const isAdmin = (user?.role ?? '').toLowerCase() === 'admin';
  const twoFactorEnabled = Boolean(user?.two_factor_enabled);
  const bumpAuditRefresh = useCallback(() => {
    setAuditRefreshToken((prev) => prev + 1);
  }, []);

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

      <SecurityTwoFactorCard onAuditMutated={bumpAuditRefresh} />
      <SecurityPasswordCard onAuditMutated={bumpAuditRefresh} />

      {isAdmin ? (
        <>
          <SecurityUsersCard currentUserId={user?.id} onAuditMutated={bumpAuditRefresh} />
          <SecurityAuditCard refreshToken={auditRefreshToken} />
        </>
      ) : null}
    </div>
  );
}
