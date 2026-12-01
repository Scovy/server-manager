/**
 * ContainerStatsTable — memory and CPU usage for running containers.
 *
 * Empty states stay honest about *why* there are no rows: waiting for
 * the first sample (data absent) is not the same as a Docker engine
 * that reports zero containers. "Manage containers" links to the
 * Containers page, which reads Docker directly.
 */

import { Link } from 'react-router-dom';
import type { ContainerStat, ContainerSummary } from '../types/metrics';
import { useI18n } from '../i18n/LanguageProvider';
import { dockerStatusWord, fill } from '../i18n/dictionary';
import './ContainerStatsTable.css';

interface ContainerStatsTableProps {
  /** True once any metrics sample has arrived (tables vs. no data). */
  hasData: boolean;
  /** Docker `docker ps` counts of the same sample; null on older backends. */
  summary: ContainerSummary | null;
  /** Per-container stats. Empty if Docker is unavailable. */
  containers: ContainerStat[];
}

function statusDotClass(status: string): string {
  if (status === 'running') return 'status-dot--ok';
  if (status === 'paused') return 'status-dot--paused';
  if (status === 'dead') return 'status-dot--dead';
  return 'status-dot--stopped';
}

/** Status word for humans; the raw payload word stays in data-status. */
function StatusWord({ status, word }: { status: string; word: string }) {
  return <span className="container-stats__status-word" data-status={status}>{word}</span>;
}

export default function ContainerStatsTable({ hasData, summary, containers }: ContainerStatsTableProps) {
  const { dict, formatNumber } = useI18n();
  let emptyTitle: string | null = null;
  let emptySub: string | null = null;

  if (!hasData) {
    emptyTitle = dict.tableEmptyWaiting;
    emptySub = dict.tableEmptyWaitingSub;
  } else if (containers.length === 0) {
    if (summary && summary.total > 0) {
      emptyTitle = dict.tableEmptyNoReporting;
      emptySub = fill(dict.tableEmptyNoReportingSub, {
        n: formatNumber(summary.running),
        total: formatNumber(summary.total),
      });
    } else if (summary) {
      emptyTitle = dict.tableEmptyHost;
      emptySub = dict.tableEmptyHostSub;
    } else {
      emptyTitle = dict.tableEmptyNoStats;
      emptySub = dict.tableEmptyNoStatsSub;
    }
  }

  return (
    <article className="card container-stats">
      <div className="container-stats__head">
        <h3 className="container-stats__title">{dict.tableTitle}</h3>
        <Link to="/containers" className="container-stats__manage">
          {dict.tableManage}
        </Link>
      </div>

      {emptyTitle !== null ? (
        <div className="container-stats-empty">
          <p>{emptyTitle}</p>
          {emptySub && <p className="container-stats-sub">{emptySub}</p>}
        </div>
      ) : (
        <div
          className="container-stats__table-wrap"
          tabIndex={0}
          role="region"
          aria-label={dict.tableAria}
        >
          <table className="container-stats__table">
            <thead>
              <tr>
                <th>{dict.tableStatus}</th>
                <th>{dict.tableName}</th>
                <th className="text-right">{dict.tableCpu}</th>
                <th className="text-right">{dict.tableMemory}</th>
              </tr>
            </thead>
            <tbody>
              {/* Sort by highest CPU usage first */}
              {[...containers].sort((a, b) => b.cpu_percent - a.cpu_percent).map((c) => (
                <tr key={c.id}>
                  <td className="container-stats__status">
                    <span className={`status-dot ${statusDotClass(c.status)}`} aria-hidden="true" />
                    <StatusWord status={c.status} word={dockerStatusWord(dict, c.status)} />
                  </td>
                  <td className="font-mono container-stats__name">{c.name}</td>
                  <td className="text-right tabular-nums">
                    {formatNumber(c.cpu_percent, 1)}%
                  </td>
                  <td className="text-right tabular-nums text-muted">
                    {formatNumber(c.mem_usage_mb, 0)} MB
                    {c.mem_limit_mb > 0 && ` / ${formatNumber(c.mem_limit_mb, 0)} MB`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  );
}
