import { dockerStatusWord } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import type { ContainerDetail, ContainerStats } from '../../types/containers';

interface ContainerOverviewTabProps {
  container: ContainerDetail;
  stats: ContainerStats | null;
  publishedPorts: string[];
}

export default function ContainerOverviewTab({
  container,
  stats,
  publishedPorts,
}: ContainerOverviewTabProps) {
  const { dict, formatNumber } = useI18n();

  return (
    <div className="containers-overview" role="tabpanel">
      <dl className="ops-facts containers-detail__stats">
        <div>
          <dt className="ops-fact__label">{dict.containersOverviewImage}</dt>
          <dd className="ops-fact__value containers-overview__mono">{container.image}</dd>
        </div>
        <div>
          <dt className="ops-fact__label">{dict.containersOverviewStatus}</dt>
          <dd className="ops-fact__value">{dockerStatusWord(dict, container.status)}</dd>
        </div>
        <div>
          <dt className="ops-fact__label">{dict.containersOverviewCpu}</dt>
          <dd className="ops-fact__value">
            {stats ? `${formatNumber(stats.cpu_percent, 2)}%` : '—'}
          </dd>
        </div>
        <div>
          <dt className="ops-fact__label">{dict.containersOverviewMemory}</dt>
          <dd className="ops-fact__value">
            {stats
              ? `${formatNumber(stats.memory_usage_mb, 1)} / ${formatNumber(stats.memory_limit_mb, 1)} MB`
              : '—'}
          </dd>
        </div>
      </dl>

      <div className="containers-overview__lists">
        <div>
          <h3 className="ops-subhead">{dict.containersOverviewPorts}</h3>
          {publishedPorts.length === 0 ? (
            <p className="ops-empty">{dict.containersOverviewNoPorts}</p>
          ) : (
            <ul className="containers-overview__items">
              {publishedPorts.map((port) => (
                <li key={port} className="containers-overview__mono">
                  {port}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="ops-subhead">{dict.containersOverviewMounts}</h3>
          {container.raw.mounts.length === 0 ? (
            <p className="ops-empty">{dict.containersOverviewNoMounts}</p>
          ) : (
            <ul className="containers-overview__items">
              {container.raw.mounts.map((mount, idx) => {
                const src =
                  typeof mount.source === 'string' && mount.source ? mount.source : '(volume)';
                const dst =
                  typeof mount.destination === 'string' && mount.destination
                    ? mount.destination
                    : '/';
                return (
                  <li key={`${src}-${dst}-${idx}`} className="containers-overview__mono">
                    {src} → {dst}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
