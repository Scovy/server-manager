import type { FormEvent } from 'react';
import { useI18n } from '../../i18n/LanguageProvider';
import type { DockerVolume } from '../../types/dockerResources';
import { formatBytes } from '../../utils/format';

interface StorageVolumesSectionProps {
  volumes: DockerVolume[];
  loading: boolean;
  creating: boolean;
  newVolumeName: string;
  deletingKey: string;
  onVolumeNameChange: (value: string) => void;
  onCreateVolume: (event: FormEvent) => void;
  onRequestDelete: (name: string) => void;
}

export default function StorageVolumesSection({
  volumes,
  loading,
  creating,
  newVolumeName,
  deletingKey,
  onVolumeNameChange,
  onCreateVolume,
  onRequestDelete,
}: StorageVolumesSectionProps) {
  const { dict, locale } = useI18n();

  function getVolumeOwner(volume: DockerVolume): string {
    if (volume.used_by.length > 0) return volume.used_by.join(', ');
    if (volume.app_hint) return volume.app_hint;
    return /^[a-f0-9]{32,64}$/.test(volume.name) ? dict.storageAnonymousVol : '—';
  }

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.storageVolumesTitle}</h2>
      </div>
      <div className="ops-section__body">
        <form className="docker-resource-create" onSubmit={onCreateVolume}>
          <input
            className="input"
            value={newVolumeName}
            onChange={(e) => onVolumeNameChange(e.target.value)}
            placeholder={dict.storageVolumeNamePlaceholder}
            disabled={creating}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={creating || !newVolumeName.trim()}
          >
            {creating ? dict.storageCreatingVolume : dict.storageCreateVolume}
          </button>
        </form>
        <div className="ops-scroll" role="region" aria-label={dict.storageVolumesTableAria} tabIndex={0}>
          <table className="ops-table docker-resource-table">
            <thead>
              <tr>
                <th scope="col">{dict.storageColName}</th>
                <th scope="col">{dict.storageColUsedBy}</th>
                <th scope="col">{dict.storageColDriver}</th>
                <th scope="col">{dict.storageColRefs}</th>
                <th scope="col">{dict.storageColSize}</th>
                <th scope="col">{dict.storageColMountpoint}</th>
                <th scope="col">{dict.storageColActions}</th>
              </tr>
            </thead>
            <tbody>
              {volumes.map((volume) => {
                const busy = deletingKey === `vol:${volume.name}`;
                const owner = getVolumeOwner(volume);
                return (
                  <tr key={volume.name}>
                    <td>
                      <span
                        className="docker-resource-table__truncate docker-resource-table__truncate--name"
                        title={volume.name}
                      >
                        {volume.name}
                      </span>
                    </td>
                    <td>
                      <span
                        className="docker-resource-table__truncate docker-resource-table__truncate--owner"
                        title={owner}
                      >
                        {owner}
                      </span>
                    </td>
                    <td>{volume.driver}</td>
                    <td>{volume.ref_count}</td>
                    <td>{formatBytes(volume.size_bytes, locale)}</td>
                    <td>
                      {volume.mountpoint ? (
                        <span
                          className="docker-resource-table__truncate docker-resource-table__truncate--mountpoint"
                          title={volume.mountpoint}
                        >
                          {volume.mountpoint}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn ${volume.in_use ? 'btn-secondary' : 'btn-danger'}`}
                        onClick={() => onRequestDelete(volume.name)}
                        disabled={volume.in_use || busy}
                        title={volume.in_use ? dict.storageInUse : dict.commonDelete}
                      >
                        {volume.in_use ? dict.storageInUse : dict.commonDelete}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && volumes.length === 0 ? (
          <p className="ops-empty">{dict.storageLoadingVolumes}</p>
        ) : null}
        {!loading && volumes.length === 0 ? (
          <p className="ops-empty">{dict.storageNoVolumes}</p>
        ) : null}
      </div>
    </section>
  );
}
