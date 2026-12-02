import { useI18n } from '../../i18n/LanguageProvider';
import type { DockerImage } from '../../types/dockerResources';
import { formatBytes } from '../../utils/format';

interface StorageImagesSectionProps {
  images: DockerImage[];
  loading: boolean;
  pruning: boolean;
  deletingKey: string;
  onPrune: () => void;
  onRequestDelete: (id: string, name: string) => void;
}

export default function StorageImagesSection({
  images,
  loading,
  pruning,
  deletingKey,
  onPrune,
  onRequestDelete,
}: StorageImagesSectionProps) {
  const { dict, locale } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.storageImagesTitle}</h2>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onPrune}
          disabled={pruning || loading}
        >
          {pruning ? dict.storagePruningImages : dict.storagePruneImages}
        </button>
      </div>
      <div className="ops-section__body">
        <div className="ops-scroll" role="region" aria-label={dict.storageImagesTableAria} tabIndex={0}>
          <table className="ops-table docker-resource-table">
            <thead>
              <tr>
                <th scope="col">{dict.storageColTag}</th>
                <th scope="col">{dict.storageColId}</th>
                <th scope="col">{dict.storageColSize}</th>
                <th scope="col">{dict.storageColActions}</th>
              </tr>
            </thead>
            <tbody>
              {images.map((image) => {
                const label = image.tags[0] || `<none> (${image.id})`;
                const busy = deletingKey === `img:${image.id}`;
                return (
                  <tr key={image.full_id || image.id}>
                    <td>
                      <span
                        className="docker-resource-table__truncate docker-resource-table__truncate--name"
                        title={image.tags.join(', ') || image.id}
                      >
                        {label}
                      </span>
                    </td>
                    <td>{image.id}</td>
                    <td>{formatBytes(image.size_bytes, locale)}</td>
                    <td>
                      <button
                        type="button"
                        className={`btn ${image.in_use ? 'btn-secondary' : 'btn-danger'}`}
                        disabled={image.in_use || busy}
                        onClick={() => onRequestDelete(image.id, label)}
                      >
                        {image.in_use ? dict.storageInUse : dict.commonDelete}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && images.length === 0 ? (
          <p className="ops-empty">{dict.storageLoadingImages}</p>
        ) : null}
        {!loading && images.length === 0 ? <p className="ops-empty">{dict.storageNoImages}</p> : null}
      </div>
    </section>
  );
}
