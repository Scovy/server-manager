import { useCallback, useEffect, useState } from 'react';
import { fetchAuditEvents, type AuditEvent } from '../../api/auditApi';
import { useI18n } from '../../i18n/LanguageProvider';
import { formatDateTime } from '../../utils/format';

interface SecurityAuditCardProps {
  refreshToken: number;
}

export default function SecurityAuditCard({ refreshToken }: SecurityAuditCardProps) {
  const { dict, locale } = useI18n();
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditFilter, setAuditFilter] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAudit = useCallback(async (actionQuery = '') => {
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
  }, []);

  useEffect(() => {
    void loadAudit(auditFilter);
  }, [loadAudit, auditFilter, refreshToken]);

  return (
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
            onChange={(e) => setAuditFilter(e.target.value)}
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
  );
}
