import { memo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatRate, rateUnit } from '../metrics/metricsSeries';
import type { MetricsRange } from '../types/metrics';
import { useI18n } from '../i18n/LanguageProvider';
import { fill } from '../i18n/dictionary';
import {
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  formatChartAxisTick,
  formatChartTooltipLabel,
} from './charts/chartUtils';
import './MetricChart.css';

interface NetworkChartProps {
  title: string;
  /** Minute-bucketed per-minute peaks in bytes/s (null = break the line). */
  data: Array<{ ts: number; sent_rate: number | null; recv_rate: number | null }>;
  /** Newest live RX/TX in bytes/s; null => '—', never masked as 0. */
  currentRx: number | null;
  currentTx: number | null;
  /** Fixed X domain [start, end] in epoch ms (hourWindow). */
  xDomain: [number, number];
  /** X tick positions in epoch ms. */
  ticks: number[];
  /** Selected time range window (defaults to '1h'). */
  range?: MetricsRange;
  /** Optional override for the range subtitle shown in the chart header. */
  rangeLabel?: string;
}

function NetworkChart({
  title,
  data,
  currentRx,
  currentTx,
  xDomain,
  ticks,
  range = '1h',
  rangeLabel,
}: NetworkChartProps) {
  const { dict, locale, formatNumber } = useI18n();
  const formatTick = (ts: number) => formatChartAxisTick(ts, locale, range);
  const rx = currentRx === null ? '—' : formatRate(currentRx, formatNumber);
  const tx = currentTx === null ? '—' : formatRate(currentTx, formatNumber);
  // aria states null rates as unavailable; the visible '—' is display-only
  const ariaPart = (raw: number | null, suffix: string) =>
    raw === null ? dict.chartUnavailable : `${formatRate(raw, formatNumber)} ${suffix}`;

  // One shared unit for the whole Y axis keeps tick labels narrow on
  // mobile; the tooltip keeps fully formatted per-value units.
  const peak = data.reduce((max, p) => Math.max(max, p.sent_rate ?? 0, p.recv_rate ?? 0), 0);
  const { size, unit } = rateUnit(peak);
  const axisTick = (val: unknown) => {
    const scaled = Number(val) / size;
    // zero-digit formatting rounds; no pre-rounding needed
    const text = scaled === 0 ? '0' : scaled < 10 ? formatNumber(scaled, 1) : formatNumber(scaled);
    return `${text} ${unit}`;
  };

  return (
    <article className="card metric-chart">
      <header className="metric-chart__header">
        <h3 className="metric-chart__title">{title}</h3>
        <div className="metric-chart__meta">
          <span
            className="metric-chart__current"
            aria-label={fill(dict.chartTrafficAria, {
              rx: ariaPart(currentRx, dict.chartReceived),
              tx: ariaPart(currentTx, dict.chartSent),
            })}
          >
            <span aria-hidden="true">↓ {rx}</span>
            <span aria-hidden="true">↑ {tx}</span>
          </span>
          <span className="metric-chart__range">{rangeLabel ?? dict.chartRange}</span>
        </div>
      </header>
      <div className="metric-chart__container">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
            <XAxis
              dataKey="ts"
              type="number"
              domain={xDomain}
              ticks={ticks}
              tickFormatter={formatTick}
              // Fixed window: overflow skews/clock drift clip instead of expanding the domain
              allowDataOverflow
              stroke="var(--color-text-muted)"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
            />
            <YAxis
              width={56}
              stroke="var(--color-text-muted)"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              domain={[0, 'auto']}
              tickFormatter={axisTick}
            />
            <Tooltip
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              formatter={(value: unknown, name) => [
                formatRate(Number(value) || 0, formatNumber),
                String(name ?? ''),
              ]}
              labelFormatter={(ts: unknown) => formatChartTooltipLabel(Number(ts), locale, range)}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
            />
            <Legend
              verticalAlign="top"
              align="right"
              wrapperStyle={{ color: 'var(--color-text-muted)', fontSize: '12px' }}
            />
            <Line
              type="monotone"
              dataKey="sent_rate"
              name={dict.chartTx}
              stroke="var(--dash-marine)"
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="recv_rate"
              name={dict.chartRx}
              stroke="var(--dash-teal)"
              strokeWidth={2}
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}

export default memo(NetworkChart);
