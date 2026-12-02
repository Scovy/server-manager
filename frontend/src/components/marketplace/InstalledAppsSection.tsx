import { dockerStatusWord, fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import type { InstalledApp } from '../../types/marketplace';
import { resolveAppUrl } from '../../utils/format';

interface InstalledAppsSectionProps {
  apps: InstalledApp[];
  loading: boolean;
  error: unknown;
  updatingAppName: string;
  removingAppName: string;
  onUpdate: (appName: string) => void;
  onRequestRemove: (app: InstalledApp) => void;
}

export default function InstalledAppsSection({
  apps,
  loading,
  error,
  updatingAppName,
  removingAppName,
  onUpdate,
  onRequestRemove,
}: InstalledAppsSectionProps) {
  const { dict } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.marketInstalledTitle}</h2>
      </div>
      <div className="ops-section__body">
        {error ? (
          <div className="ops-note ops-note--error" role="alert">
            {error instanceof Error ? error.message : dict.marketInstalledError}
          </div>
        ) : loading ? (
          <p className="ops-empty">{dict.marketLoadingInstalled}</p>
        ) : apps.length === 0 ? (
          <p className="ops-empty">{dict.marketNoInstalled}</p>
        ) : (
          <div className="marketplace-installed__list">
            {apps.map((app) => {
              const isOrphan = app.status === 'not-found';
              const resolvedUrl = app.app_url ? resolveAppUrl(app.app_url) : '';
              return (
                <div className="marketplace-installed__item" key={app.id}>
                  <div className="marketplace-installed__info">
                    <div className="marketplace-catalog__titlerow">
                      <h3>{app.app_name}</h3>
                      {isOrphan ? (
                        <span className="badge badge-warning">{dict.marketOrphanWarning}</span>
                      ) : null}
                    </div>
                    <p>
                      {fill(dict.marketOnPort, {
                        template: app.template_id,
                        port: app.host_port,
                        status: dockerStatusWord(dict, app.status),
                      })}
                    </p>
                  </div>
                  <div className="marketplace-installed__actions">
                    {resolvedUrl && !isOrphan ? (
                      <a
                        className="btn btn-secondary"
                        href={resolvedUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {dict.commonOpenApp}
                      </a>
                    ) : null}
                    {!isOrphan ? (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => onUpdate(app.app_name)}
                        disabled={
                          updatingAppName === app.app_name || removingAppName === app.app_name
                        }
                      >
                        {updatingAppName === app.app_name
                          ? dict.marketUpdating
                          : dict.marketUpdateBtn}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => onRequestRemove(app)}
                      disabled={removingAppName === app.app_name}
                    >
                      {removingAppName === app.app_name
                        ? dict.marketRemoving
                        : dict.marketRemoveBtn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
