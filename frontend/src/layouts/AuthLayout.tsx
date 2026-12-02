import type { ReactNode } from 'react';
import Icon from '../components/Icon';
import LanguageSelect from '../components/LanguageSelect';
import './AuthLayout.css';

interface AuthLayoutProps {
  /** Form column heading. */
  title: string;
  /** Sentence under the heading. */
  subtitle?: string;
  /** Identity panel lead paragraph. */
  lead: string;
  /** Identity panel context list — real product facts, rendered as a ruled ledger. */
  points?: readonly string[];
  /** Small uppercase line at the bottom of the identity panel. */
  panelMeta?: string;
  /** Footer under the form (badges, meta), set off by a hairline rule. */
  formMeta?: ReactNode;
  children: ReactNode;
}

/**
 * AuthLayout — the municipal service-bulletin entry shared by the auth pages.
 *
 * Desktop: a petrol identity panel (wordmark, composed context, issue meta)
 * beside a paper column carrying the form. Mobile: the identity collapses to
 * a minimal petrol strip above the paper form.
 */
export default function AuthLayout({
  title,
  subtitle,
  lead,
  points,
  panelMeta,
  formMeta,
  children,
}: AuthLayoutProps) {
  return (
    <div className="auth">
      <div className="auth__panel">
        <div className="auth__wordmark" style={{ justifyContent: 'space-between', width: '100%' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
            <Icon name="homelab" size={22} />
            <span className="auth__wordmark-text">Homelab Dashboard</span>
          </span>
          <LanguageSelect />
        </div>

        <div className="auth__panel-body">
          <p className="auth__lead">{lead}</p>
          {points && points.length > 0 ? (
            <ul className="auth__points">
              {points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          ) : null}
        </div>

        {panelMeta ? <p className="auth__panel-meta">{panelMeta}</p> : null}
      </div>

      <main className="auth__paper">
        <div className="auth__form-col">
          <div className="auth__head">
            <h1 className="auth__title">{title}</h1>
            {subtitle ? <p className="auth__subtitle">{subtitle}</p> : null}
          </div>
          {children}
          {formMeta ? <div className="auth__form-meta">{formMeta}</div> : null}
        </div>
      </main>
    </div>
  );
}
