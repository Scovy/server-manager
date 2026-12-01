/**
 * FreshnessBadge — shows whether the latest metric sample is fresh or
 * stale, its age measured from the sample's own time, and the time the
 * sample was taken as a concise local clock, machine-readable through
 * <time dateTime>.
 *
 * The age ticker updates every second even while the stream is down, but
 * the age line is aria-hidden so screen readers only hear the Fresh/Stale
 * state change (role="status"). The <time> element stays exposed: it
 * changes every second too, but it sits outside the role="status" badge,
 * so no live region re-announces it.
 */

import { useNow } from '../hooks/useNow';
import { STALE_AFTER_MS } from '../metrics/metricsSeries';
import { useI18n } from '../i18n/LanguageProvider';
import { fill } from '../i18n/dictionary';
import type { NumFmt } from '../i18n/dictionary';
import '../pages/Dashboard.css';

function formatAge(ageMs: number, fmt: NumFmt): string {
  const seconds = Math.round(ageMs / 1000);
  if (seconds < 90) return `${fmt(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return `${fmt(minutes)} min`;
  return `${fmt(minutes / 60, 1)} h`;
}

/** Concise local HH:mm:ss of the sample time (24 h clock in both languages). */
function formatClock(ts: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(ts);
}

export default function FreshnessBadge({ sampleTs }: { sampleTs: number | null }) {
  const now = useNow(1_000);
  const { dict, locale, formatNumber } = useI18n();

  if (sampleTs === null) {
    return (
      <span className="badge badge-warning status-indicator" role="status">
        <span className="status-indicator__dot" />
        {dict.freshNoData}
      </span>
    );
  }

  const age = Math.max(0, now - sampleTs);
  const fresh = age <= STALE_AFTER_MS;

  return (
    <span className="status-indicator-wrap">
      <span className={`badge status-indicator ${fresh ? 'badge-success' : 'badge-danger'}`} role="status">
        <span className="status-indicator__dot" />
        {fresh ? dict.freshFresh : dict.freshStale}
      </span>
      <span className="status-indicator__age" aria-hidden="true">
        {fill(dict.freshAge, { age: formatAge(age, formatNumber) })}
      </span>
      <time className="status-indicator__clock" dateTime={new Date(sampleTs).toISOString()}>
        {formatClock(sampleTs, locale)}
      </time>
    </span>
  );
}
