/**
 * MetricCard — one reading segment inside the dashboard readings strip.
 *
 * A flat ledger cell, not a hero tile: small caps label, one large
 * tabular value and an optional context line. Status coloring:
 *  - value < warning threshold: ink (petrol)
 *  - value >= warning threshold: amber
 *  - value >= danger threshold: rust
 * `value === null` renders an em dash — unavailable is never zero.
 */

import type { ReactNode } from 'react';
import { useI18n } from '../i18n/LanguageProvider';
import { fill } from '../i18n/dictionary';
import './MetricCard.css';

interface MetricCardProps {
  /** Card label, e.g. "CPU Usage". */
  label: string;
  /** Primary numeric value to display (percentage or other); null while unavailable. */
  value: number | null;
  /** Unit string appended to the value, e.g. "%" or " GB". */
  unit?: string;
  /** Optional secondary line, e.g. "7.6 / 16 GB". */
  subtitle?: string;
  /** Optional percentage (0–100) rendered as a native <meter> bar. */
  meterPercent?: number | null;
  /** Optional extra line under the subtitle (e.g. status chips). */
  below?: ReactNode;
  /** Percentage at which the value turns amber (default 70). */
  warnThreshold?: number;
  /** Percentage at which the value turns rust (default 90). */
  dangerThreshold?: number;
}

function getStatusClass(value: number | null, warn: number, danger: number): string {
  if (value === null) return '';
  if (value >= danger) return 'metric-card--danger';
  if (value >= warn) return 'metric-card--warning';
  return 'metric-card--ok';
}

export default function MetricCard({
  label,
  value,
  unit = '%',
  subtitle,
  meterPercent = null,
  below,
  warnThreshold = 70,
  dangerThreshold = 90,
}: MetricCardProps) {
  const statusClass = getStatusClass(value, warnThreshold, dangerThreshold);
  const { dict, formatNumber } = useI18n();

  return (
    <article className={`metric-card ${statusClass}`} role="region" aria-label={label}>
      <div className="metric-card__body">
        <span className="metric-card__label">{label}</span>
        <span className="metric-card__value">
          {value !== null ? (
            <>
              {formatNumber(value, Number.isInteger(value) ? 0 : 1)}
              {unit && <span className="metric-card__unit">{unit}</span>}
            </>
          ) : (
            <span className="metric-card__loading">—</span>
          )}
        </span>
        {subtitle && <span className="metric-card__subtitle">{subtitle}</span>}
        {meterPercent !== null && (
          <meter
            className="metric-card__meter"
            min={0}
            max={100}
            low={warnThreshold}
            high={dangerThreshold}
            optimum={0}
            value={meterPercent}
            aria-label={fill(dict.cardMeterAria, { label, v: formatNumber(meterPercent, 0) })}
          />
        )}
        {below && <div className="metric-card__below">{below}</div>}
      </div>
    </article>
  );
}
