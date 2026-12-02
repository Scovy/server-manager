import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/LanguageProvider';
import ThemeSelect from '../theme/ThemeSelect';
import './Settings.css';

/**
 * Settings — a short index to the configuration surfaces that exist today.
 * No settings are invented here; each row points to a real, shipped page
 * — except the theme row, which acts in place through the shared
 * ThemeSelect component.
 */
export default function Settings() {
  const { dict } = useI18n();

  return (
    <div className="settings-page">
      <header className="settings-page__header">
        <h1 className="settings-page__title">{dict.settingsTitle}</h1>
        <p className="settings-page__lead">
          {dict.settingsLead}
        </p>
      </header>

      <ul className="settings-index">
        <li>
          <Link className="settings-index__row" to="/security">
            <span className="settings-index__title">{dict.settingsTwoFaTitle}</span>
            <span className="settings-index__desc">
              {dict.settingsTwoFaDesc}
            </span>
          </Link>
        </li>
        <li>
          <Link className="settings-index__row" to="/dashboard#alerts">
            <span className="settings-index__title">{dict.settingsAlertsTitle}</span>
            <span className="settings-index__desc">
              {dict.settingsAlertsDesc}
            </span>
          </Link>
        </li>
        <li>
          <Link className="settings-index__row" to="/backup#schedule">
            <span className="settings-index__title">{dict.settingsScheduledBackupsTitle}</span>
            <span className="settings-index__desc">
              {dict.settingsScheduledBackupsDesc}
            </span>
          </Link>
        </li>
        <li>
          <Link className="settings-index__row" to="/security#audit">
            <span className="settings-index__title">{dict.settingsAuditTitle}</span>
            <span className="settings-index__desc">
              {dict.settingsAuditDesc}
            </span>
          </Link>
        </li>
        <li>
          <div className="settings-index__row settings-index__row--static">
            <span className="settings-index__title">{dict.settingsThemeTitle}</span>
            <span className="settings-index__desc">
              {dict.settingsThemeDesc}
            </span>
            <ThemeSelect
              label={dict.themeLabel}
              system={dict.themeSystem}
              light={dict.themeLight}
              dark={dict.themeDark}
            />
          </div>
        </li>
      </ul>
    </div>
  );
}
