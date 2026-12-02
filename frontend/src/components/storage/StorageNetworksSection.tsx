import { useI18n } from '../../i18n/LanguageProvider';
import type { DockerNetwork } from '../../types/dockerResources';

interface StorageNetworksSectionProps {
  networks: DockerNetwork[];
  loading: boolean;
  deletingKey: string;
  onRequestDelete: (id: string, name: string) => void;
}

export default function StorageNetworksSection({
  networks,
  loading,
  deletingKey,
  onRequestDelete,
}: StorageNetworksSectionProps) {
  const { dict } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.storageNetworksTitle}</h2>
      </div>
      <div className="ops-section__body">
        <div className="ops-scroll" role="region" aria-label={dict.storageNetworksTableAria} tabIndex={0}>
          <table className="ops-table docker-resource-table">
            <thead>
              <tr>
                <th scope="col">{dict.storageColName}</th>
                <th scope="col">{dict.storageColDriver}</th>
                <th scope="col">{dict.storageColContainers}</th>
                <th scope="col">{dict.storageColActions}</th>
              </tr>
            </thead>
            <tbody>
              {networks.map((network) => {
                const locked = network.protected || network.containers > 0;
                const busy = deletingKey === `net:${network.id}`;
                const label = network.protected
                  ? dict.storageProtected
                  : network.containers > 0
                    ? dict.storageInUse
                    : dict.commonDelete;
                return (
                  <tr key={network.id}>
                    <td>{network.name}</td>
                    <td>{network.driver}</td>
                    <td>{network.containers}</td>
                    <td>
                      <button
                        type="button"
                        className={`btn ${locked ? 'btn-secondary' : 'btn-danger'}`}
                        onClick={() => onRequestDelete(network.id, network.name)}
                        disabled={locked || busy}
                        title={label}
                      >
                        {label}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && networks.length === 0 ? (
          <p className="ops-empty">{dict.storageLoadingNetworks}</p>
        ) : null}
        {!loading && networks.length === 0 ? (
          <p className="ops-empty">{dict.storageNoNetworks}</p>
        ) : null}
      </div>
    </section>
  );
}
