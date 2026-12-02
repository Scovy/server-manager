import type { CSSProperties } from 'react';
import type { MetricsRange } from '../../types/metrics';

export const CHART_TOOLTIP_CONTENT_STYLE: CSSProperties = {
  backgroundColor: 'var(--color-bg-card)',
  borderColor: 'var(--color-border)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--color-text-primary)',
  boxShadow: 'var(--shadow-md)',
};

export const CHART_TOOLTIP_ITEM_STYLE: CSSProperties = {
  color: 'var(--color-text-primary)',
  fontWeight: 600,
};

export const CHART_TOOLTIP_LABEL_STYLE: CSSProperties = {
  color: 'var(--color-text-muted)',
  marginBottom: '4px',
};

export function formatChartAxisTick(
  ts: number,
  locale: string,
  range: MetricsRange = '1h',
): string {
  const date = new Date(ts);
  if (range === '7d') {
    return date.toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  return date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

export function formatChartTooltipLabel(
  ts: number,
  locale: string,
  range: MetricsRange = '1h',
): string {
  const date = new Date(ts);
  if (range === '7d' || range === '24h') {
    return date.toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: range === '24h' ? '2-digit' : undefined,
      hourCycle: 'h23',
    });
  }
  return date.toLocaleTimeString(locale, { hourCycle: 'h23' });
}
