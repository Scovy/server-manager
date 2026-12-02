import { dockerStatusWord } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import type { ContainerItem } from '../../types/containers';
import { statusBadgeClass } from '../../utils/containerUrl';

interface ContainerListPanelProps {
  containers: ContainerItem[];
  selectedId: string;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
}

export default function ContainerListPanel({
  containers,
  selectedId,
  search,
  onSearchChange,
  onSelect,
}: ContainerListPanelProps) {
  const { dict } = useI18n();

  return (
    <section className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.containersTitle}</h2>
      </div>
      <div className="ops-section__body">
        <input
          type="search"
          className="input"
          placeholder={dict.containersSearchPlaceholder}
          aria-label={dict.containersSearchPlaceholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          data-testid="containers-search"
        />
        {containers.length === 0 ? (
          <p className="ops-empty" data-testid="containers-empty-list">
            {search.trim() ? dict.containersEmptySearch : dict.containersEmptyList}
          </p>
        ) : (
          <div className="containers-list__items" data-testid="containers-list">
            {containers.map((container) => (
              <button
                type="button"
                key={container.id}
                className={`containers-list__item ${selectedId === container.id ? 'is-active' : ''}`}
                aria-pressed={selectedId === container.id}
                onClick={() => onSelect(container.id)}
              >
                <div className="containers-list__row">
                  <strong>{container.name}</strong>
                  <span className={`badge ${statusBadgeClass(container.status)}`}>
                    {dockerStatusWord(dict, container.status)}
                  </span>
                </div>
                <div className="containers-list__meta">
                  <span title={container.image}>{container.image}</span>
                  <span title={container.id}>{container.id}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
