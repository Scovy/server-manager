import { useI18n } from '../../i18n/LanguageProvider';
import type { DockerDisk } from '../../types/dockerResources';
import { formatBytes } from '../../utils/format';

interface StorageDisksSectionProps {
  disks: DockerDisk[];
  loading: boolean;
}

export default function StorageDisksSection({ disks, loading }: StorageDisksSectionProps) {
  const { dict, locale, formatNumber } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.storageDisksTitle}</h2>
      </div>
      <div className="ops-section__body">
        <div className="ops-scroll" role="region" aria-label={dict.storageDisksTableAria} tabIndex={0}>
          <table className="ops-table docker-resource-table">
            <thead>
              <tr>
                <th scope="col">{dict.storageColMountpoint}</th>
                <th scope="col">{dict.storageColDevice}</th>
                <th scope="col">{dict.storageColFs}</th>
                <th scope="col">{dict.storageColUsed}</th>
                <th scope="col">{dict.storageColTotal}</th>
                <th scope="col">{dict.storageColFree}</th>
                <th scope="col">{dict.storageColUsage}</th>
              </tr>
            </thead>
            <tbody>
              {disks.map((disk) => (
                <tr key={`${disk.device}-${disk.mountpoint}`}>
                  <td>
                    <span
                      className="docker-resource-table__truncate docker-resource-table__truncate--mountpoint"
                      title={disk.mountpoint}
                    >
                      {disk.mountpoint}
                    </span>
                  </td>
                  <td>
                    {disk.device ? (
                      <span
                        className="docker-resource-table__truncate docker-resource-table__truncate--device"
                        title={disk.device}
                      >
                        {disk.device}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{disk.fstype || '—'}</td>
                  <td>{formatBytes(disk.used_bytes, locale)}</td>
                  <td>{formatBytes(disk.total_bytes, locale)}</td>
                  <td>{formatBytes(disk.free_bytes, locale)}</td>
                  <td>{formatNumber(disk.percent, 1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && disks.length === 0 ? <p className="ops-empty">{dict.storageLoadingDisks}</p> : null}
        {!loading && disks.length === 0 ? <p className="ops-empty">{dict.storageNoDisks}</p> : null}
      </div>
    </section>
  );
}
