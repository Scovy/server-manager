/**
 * Dashboard page — The main overview with live system metrics.
 *
 * Structured as a status dispatch ledger, top-down by authority:
 * 1. Status dispatch — connection state, sample age and the real
 *    exceptions/missing data of the moment (no invented all-clear)
 * 2. Readings strip — one flat segmented surface with current CPU,
 *    RAM, disk and container readings
 * 3. Chart band — CPU/RAM (%) and network throughput history, each a
 *    per-minute peak series over the exact rolling hour [now−1h, now]
 *    on a real numeric time axis
 * 4. Container stats table + alert threshold configuration
 *
 * Uses the `useMetricsWS` hook for the live stream and the metrics
 * history REST endpoint for cold load and reconnect catch-up. A failed
 * history load is stated in the dispatch with a Retry, never swallowed.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useMetricsWS } from '../hooks/useMetricsWS';
import {
  bucketValueByMinute,
  hourWindow,
  inWindow,
  LIVE_MAX_DT_MS,
  latestRate,
  mergeNetworkBuckets,
  mergeSeries,
  parseMetricsTimestamp,
  REST_MAX_DT_MS,
  STALE_AFTER_MS,
  toNetworkRates,
} from '../metrics/metricsSeries';
import type { ChartPoint } from '../metrics/metricsSeries';
import { fetchMetricsHistory } from '../api/metricsApi';
import type { HistoryPoint, MetricsRange, MetricsSnapshot, WSStatus } from '../types/metrics';
import { useI18n } from '../i18n/LanguageProvider';
import { fill } from '../i18n/dictionary';
import type { Dictionary, NumFmt } from '../i18n/dictionary';

import MetricCard from '../components/MetricCard';
import MetricChart from '../components/MetricChart';
import NetworkChart from '../components/NetworkChart';
import ContainerStatsTable from '../components/ContainerStatsTable';
import AlertConfigPanel from '../components/AlertConfigPanel';
import FreshnessBadge from '../components/FreshnessBadge';
import { useNow } from '../hooks/useNow';
import './Dashboard.css';

/** 60 s storage cadence — 90 rows comfortably cover the hour window. */
const HISTORY_LIMIT = 90;

function mapHistoryPoint(pt: HistoryPoint): ChartPoint | null {
  const ts = parseMetricsTimestamp(pt.timestamp);
  if (ts === null) return null;
  return {
    ts,
    cpu: pt.cpu_percent,
    ram: pt.ram_percent,
    net_sent: pt.net_bytes_sent,
    net_recv: pt.net_bytes_recv,
  };
}

/** Disk reading context. Free space comes from the filesystem's own
 * counter — never computed as total-used (that overstates it by the
 * filesystem reserve). Older backends without the field get used/total. */
function diskSubtitle(snapshot: MetricsSnapshot | null, dict: Dictionary, fmt: NumFmt): string {
  const name = dict.dashFsName;
  if (!snapshot) return name;
  const parts = [name];
  if (snapshot.disk_source) parts.push(snapshot.disk_source);
  if (snapshot.disk_free_gb != null) {
    parts.push(fill(dict.dashGbFree, { v: fmt(snapshot.disk_free_gb, 0) }));
  } else {
    parts.push(
      fill(dict.dashGbUsedTotal, {
        used: fmt(snapshot.disk_used_gb, 0),
        total: fmt(snapshot.disk_total_gb, 0),
      }),
    );
  }
  return parts.join(' · ');
}

/** Containers reading. `containers` from older backends may list paused
 * or restarting containers too, so a missing summary is never claimed as
 * a running count unless stats actually report. */
function ContainersCard({
  snapshot,
  dict,
  fmt,
}: {
  snapshot: MetricsSnapshot | null;
  dict: Dictionary;
  fmt: NumFmt;
}) {
  const summary = snapshot?.container_summary ?? null;
  const reporting = snapshot && snapshot.containers.length > 0 && !summary
    ? snapshot.containers.length
    : null;

  let value: number | null;
  let subtitle: string;
  if (summary) {
    value = summary.running;
    subtitle = fill(dict.dashOfRunning, { n: fmt(summary.running), total: fmt(summary.total) });
  } else if (reporting !== null) {
    value = reporting;
    subtitle = dict.dashReportingStats;
  } else {
    value = null;
    subtitle = dict.dashSummaryUnavailable;
  }

  const below: ReactNode = summary ? (
    <>
      {summary.unhealthy > 0 && (
        <span className="chip chip--danger">{fill(dict.chipUnhealthy, { n: fmt(summary.unhealthy) })}</span>
      )}
      {summary.restarting > 0 && (
        <span className="chip chip--warning">{fill(dict.chipRestarting, { n: fmt(summary.restarting) })}</span>
      )}
    </>
  ) : null;

  return (
    <MetricCard
      label={dict.dashContainers}
      value={value}
      unit=""
      subtitle={subtitle}
      below={below}
    />
  );
}

export default function Dashboard() {
  const { current, currentTs, history: wsHistory, status } = useMetricsWS();
  const [range, setRange] = useState<MetricsRange>('1h');
  const [dbHistory, setDbHistory] = useState<ChartPoint[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const location = useLocation();
  const { dict, formatNumber } = useI18n();

  // React Router client navigation does not honor URL fragments — the
  // page would stay at the top on arrival. Scroll to #alerts once laid
  // out (before paint, so no flash) and land keyboard/AT context on the
  // panel heading. Plain dashboard routes carry no hash and never move.
  useLayoutEffect(() => {
    if (location.hash !== '#alerts') return;
    const panel = document.getElementById('alerts');
    if (!panel) return;
    panel.scrollIntoView();
    panel.querySelector<HTMLElement>('h3')?.focus();
  }, [location.hash]);


  const loadSeq = useRef(0);
  const loadHistory = useCallback(() => {
    const seq = ++loadSeq.current;
    const req =
      range === '1h'
        ? fetchMetricsHistory({ limit: HISTORY_LIMIT })
        : fetchMetricsHistory({ range, max_points: 120 });
    req
      .then((rows) => {
        // a newer request superseded this response — keep the newer history
        if (loadSeq.current !== seq) return;
        setDbHistory(rows.map(mapHistoryPoint).filter((p): p is ChartPoint => p !== null));
        setHistoryFailed(false);
      })
      .catch((err) => {
        if (loadSeq.current !== seq) return;
        console.warn('Failed to fetch metrics history:', err);
        setHistoryFailed(true);
      });
  }, [range]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  // Catch-up only after a lost connection ('reconnecting' → 'connected');
  // the initial connect is already covered by the cold load above.
  const prevStatus = useRef<WSStatus | null>(null);
  useEffect(() => {
    const before = prevStatus.current;
    prevStatus.current = status;
    if (status === 'connected' && before === 'reconnecting') loadHistory();
  }, [status, loadHistory]);

  const now = useNow(1_000);
  // Quantize the chart window to 15 s boundaries so Recharts SVGs and series
  // merges do not recompute every 1 s when no new bucket boundary was crossed.
  const chartNow = Math.floor(now / 15_000) * 15_000;

  // Current traffic: only fresh live samples count — a reset, a stream
  // gap or a stale/disconnected WS yields '—', never an old DB rate.
  const lastLive = useMemo(() => latestRate(wsHistory, LIVE_MAX_DT_MS), [wsHistory]);
  const liveOk = status === 'connected' && currentTs !== null && now - currentTs <= STALE_AFTER_MS;
  const currentRx = liveOk ? lastLive?.recv_rate ?? null : null;
  const currentTx = liveOk ? lastLive?.sent_rate ?? null : null;

  const rangeSpanMs =
    range === '7d' ? 7 * 24 * 60 * 60 * 1000 : range === '24h' ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;

  // Exact [chartNow−1h, chartNow] window for 1h; downsampled server points for 24h/7d.
  const window1h = useMemo(() => hourWindow(chartNow), [chartNow]);
  const restWindow = useMemo(
    () => (range === '1h' ? inWindow(dbHistory, window1h) : dbHistory),
    [dbHistory, window1h, range],
  );
  const liveWindow = useMemo(
    () => (range === '1h' ? inWindow(wsHistory, window1h) : []),
    [wsHistory, window1h, range],
  );
  const mergedWindow = useMemo(() => mergeSeries(restWindow, liveWindow), [restWindow, liveWindow]);

  const cpuSeries = useMemo(
    () =>
      range === '1h'
        ? bucketValueByMinute(mergedWindow.map((p) => ({ ts: p.ts, value: p.cpu })), window1h.bucketStarts)
        : dbHistory.map((p) => ({ ts: p.ts, value: p.cpu })),
    [mergedWindow, window1h, range, dbHistory],
  );
  const ramSeries = useMemo(
    () =>
      range === '1h'
        ? bucketValueByMinute(mergedWindow.map((p) => ({ ts: p.ts, value: p.ram })), window1h.bucketStarts)
        : dbHistory.map((p) => ({ ts: p.ts, value: p.ram })),
    [mergedWindow, window1h, range, dbHistory],
  );

  // Real context for the CPU reading: the peak of the visible window.
  const cpuPeak = useMemo(() => {
    let peak: number | null = null;
    for (const p of cpuSeries) {
      if (p.value !== null && (peak === null || p.value > peak)) peak = p.value;
    }
    return peak;
  }, [cpuSeries]);

  // Rates per source only — never across a REST/WS boundary. Live wins
  // where it has continuous coverage; REST backfills the rest.
  const liveRates = useMemo(() => toNetworkRates(liveWindow, LIVE_MAX_DT_MS), [liveWindow]);
  const restRates = useMemo(
    () => toNetworkRates(restWindow, range === '1h' ? REST_MAX_DT_MS : rangeSpanMs),
    [restWindow, range, rangeSpanMs],
  );
  const networkSeries = useMemo(
    () =>
      range === '1h'
        ? mergeNetworkBuckets(liveRates, restRates, window1h.bucketStarts)
        : restRates.map((r) => ({ ts: r.ts, sent_rate: r.sent_rate, recv_rate: r.recv_rate })),
    [liveRates, restRates, window1h, range],
  );

  const xDomain = useMemo<[number, number]>(
    () => (range === '1h' ? [window1h.start, window1h.end] : [chartNow - rangeSpanMs, chartNow]),
    [window1h.start, window1h.end, range, chartNow, rangeSpanMs],
  );
  const ticks = useMemo(() => {
    if (range === '1h') return window1h.ticks;
    const start = chartNow - rangeSpanMs;
    const step = rangeSpanMs / 4;
    return [0, 1, 2, 3, 4].map((i) => Math.round(start + i * step));
  }, [range, window1h.ticks, chartNow, rangeSpanMs]);

  let badgeClass = 'badge-warning';
  let badgeText = dict.dashConnecting;
  if (status === 'connected') {
    badgeClass = 'badge-success';
    badgeText = dict.dashConnected;
  } else if (status === 'reconnecting') {
    badgeClass = 'badge-danger';
    badgeText = dict.dashReconnecting;
  }

  // Dispatch exceptions: only what the data actually shows — never an
  // invented all-clear and never a masked failure. The framing follows
  // the data: counts from a stale sample are last-known, a missing
  // summary is stated as unavailable, and no sample yet reads as
  // waiting, not as "no exceptions".
  const summary = current?.container_summary ?? null;
  const sampleStale = currentTs !== null && now - currentTs > STALE_AFTER_MS;

  const containerExceptions: ReactNode[] = [];
  if (summary && summary.unhealthy > 0) {
    containerExceptions.push(
      <li key="unhealthy" className="dispatch__exception dispatch__exception--danger">
        {dict.dashUnhealthyCount(summary.unhealthy, formatNumber)}
        {sampleStale ? dict.dashLastKnown : ''}
      </li>,
    );
  }
  if (summary && summary.restarting > 0) {
    containerExceptions.push(
      <li key="restarting" className="dispatch__exception dispatch__exception--warning">
        {dict.dashRestartingCount(summary.restarting, formatNumber)}
        {sampleStale ? dict.dashLastKnown : ''}
      </li>,
    );
  }
  if (containerExceptions.length === 0) {
    const fallback = currentTs === null
      ? dict.dashWaiting
      : !summary
        ? dict.dashSummaryUnavailableBackend
        : sampleStale
          ? dict.dashNoneLastKnown
          : dict.dashNoneCurrent;
    containerExceptions.push(
      <li key="none" className="dispatch__none">{fallback}</li>,
    );
  }

  const exceptions: ReactNode[] = [];
  if (historyFailed) {
    exceptions.push(
      <li key="history" className="dispatch__exception dispatch__exception--load">
        {dict.dashHistoryUnavailable}
        <button type="button" className="btn btn-secondary dispatch__retry" onClick={loadHistory}>
          {dict.dashRetry}
        </button>
      </li>,
    );
  }
  exceptions.push(...containerExceptions);

  const chartRangeLabel =
    range === '1h'
      ? dict.chartRange
      : range === '24h'
        ? dict.chartRange24h
        : dict.chartRange7d;

  const cpuPeakSubtitle =
    cpuPeak === null
      ? undefined
      : range === '1h'
        ? fill(dict.dashPeak, { v: formatNumber(cpuPeak, 1) })
        : fill(dict.dashPeakRange, {
            range: range === '24h' ? dict.dashRange24h : dict.dashRange7d,
            v: formatNumber(cpuPeak, 1),
          });

  return (
    <div className="dashboard animate-fade-in">
      {/* ── Header ────────────────────────────────────────────────────────── */}
      <header className="dashboard__header">
        <h1 className="dashboard__title">{dict.dashTitle}</h1>
        <p className="dashboard__subtitle">{dict.dashSubtitle}</p>
      </header>

      {/* ── Status dispatch ────────────────────────────────────────────────── */}
      <section className="dispatch" aria-label={dict.dashDispatchAria}>
        <dl className="dispatch__grid">
          <div className="dispatch__cell">
            <dt className="dispatch__label">{dict.dashConnection}</dt>
            <dd className="dispatch__value">
              <span className={`badge ${badgeClass} status-indicator`}>
                <span className="status-indicator__dot" aria-hidden="true" />
                {badgeText}
              </span>
            </dd>
          </div>
          <div className="dispatch__cell">
            <dt className="dispatch__label">{dict.dashSampleAge}</dt>
            <dd className="dispatch__value">
              <FreshnessBadge sampleTs={currentTs} />
            </dd>
          </div>
          <div className="dispatch__cell">
            <dt className="dispatch__label">{dict.dashExceptions}</dt>
            <dd className="dispatch__value">
              <ul className="dispatch__exceptions">
                {exceptions}
              </ul>
            </dd>
          </div>
        </dl>
      </section>

      {/* ── Readings strip ────────────────────────────────────────────────── */}
      <section className="dashboard__readings" aria-label={dict.dashReadingsAria}>
        <MetricCard
          label={dict.dashCpuLabel}
          value={current?.cpu_percent ?? null}
          subtitle={cpuPeakSubtitle}
          warnThreshold={80}
          dangerThreshold={95}
        />
        <MetricCard
          label={dict.dashMemoryLabel}
          value={current?.ram_percent ?? null}
          subtitle={
            current
              ? current.ram_cached_mb && current.ram_cached_mb > 0
                ? fill(dict.dashRamCache, {
                    used: formatNumber(current.ram_used_mb / 1024, 1),
                    total: formatNumber(current.ram_total_mb / 1024, 1),
                    cache: formatNumber(current.ram_cached_mb / 1024, 1),
                  })
                : `${formatNumber(current.ram_used_mb / 1024, 1)} / ${formatNumber(current.ram_total_mb / 1024, 1)} GB`
              : undefined
          }
          warnThreshold={85}
          dangerThreshold={95}
        />
        <MetricCard
          label={dict.dashDiskLabel}
          value={current?.disk_percent ?? null}
          subtitle={diskSubtitle(current, dict, formatNumber)}
          meterPercent={current?.disk_percent ?? null}
          warnThreshold={85}
          dangerThreshold={95}
        />
        <ContainersCard snapshot={current} dict={dict} fmt={formatNumber} />
      </section>

      {/* ── Chart band ─────────────────────────────────────────────────────── */}
      <div className="dashboard__range-bar" role="group" aria-label={dict.dashRangeAria}>
        {(
          [
            ['1h', dict.dashRange1h],
            ['24h', dict.dashRange24h],
            ['7d', dict.dashRange7d],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className={`btn ${range === val ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={range === val}
            onClick={() => setRange(val)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="dashboard__charts">
        <MetricChart
          title={dict.chartCpu}
          data={cpuSeries}
          color="var(--dash-marine)"
          unit="%"
          xDomain={xDomain}
          ticks={ticks}
          range={range}
          rangeLabel={chartRangeLabel}
        />
        <MetricChart
          title={dict.chartMem}
          data={ramSeries}
          color="var(--dash-teal)"
          unit="%"
          xDomain={xDomain}
          ticks={ticks}
          range={range}
          rangeLabel={chartRangeLabel}
        />
        <NetworkChart
          title={dict.chartNet}
          data={networkSeries}
          currentRx={currentRx}
          currentTx={currentTx}
          xDomain={xDomain}
          ticks={ticks}
          range={range}
          rangeLabel={chartRangeLabel}
        />
      </div>

      {/* ── Container stats & alert settings ──────────────────────────────── */}
      <div className="dashboard__bottom">
        <ContainerStatsTable
          hasData={current !== null}
          summary={summary}
          containers={current?.containers || []}
        />
        <AlertConfigPanel initialExpanded={location.hash === '#alerts'} />
      </div>
    </div>
  );
}
