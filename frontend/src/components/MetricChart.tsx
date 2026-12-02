/**
 * MetricChart — Renders an AreaChart for a single metric over the fixed
 * one-hour window. X axis is the real numeric sample time (epoch ms),
 * with derived tick labels; missing minute buckets arrive as null values
 * and break the line instead of bridging gaps.
 */

import { memo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ValuePoint } from '../metrics/metricsSeries';
import type { MetricsRange } from '../types/metrics';
import { useI18n } from '../i18n/LanguageProvider';
import {
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  CHART_TOOLTIP_LABEL_STYLE,
  formatChartAxisTick,
  formatChartTooltipLabel,
} from './charts/chartUtils';
import './MetricChart.css';

interface MetricChartProps {
  /** Chart title. */
  title: string;
  /** Minute-bucketed samples (null value = no data in that minute). */
  data: ValuePoint[];
  /** Primary color for the flat area fill and line. */
  color: string;
  /** Value unit for axis/tooltip formatting. */
  unit: string;
  /** Fixed X domain [start, end] in epoch ms (hourWindow). */
  xDomain: [number, number];
  /** X tick positions in epoch ms. */
  ticks: number[];
  /** Selected time range window (defaults to '1h'). */
  range?: MetricsRange;
  /** Optional override for the range subtitle shown in the chart header. */
  rangeLabel?: string;
}

function MetricChart({
  title,
  data,
  color,
  unit,
  xDomain,
  ticks,
  range = '1h',
  rangeLabel,
}: MetricChartProps) {
  const { dict, locale, formatNumber } = useI18n();
  const formatTick = (ts: number) => formatChartAxisTick(ts, locale, range);

  return (
    <article className="card metric-chart">
      <header className="metric-chart__header">
        <h3 className="metric-chart__title">{title}</h3>
        <span className="metric-chart__range">{rangeLabel ?? dict.chartRange}</span>
      </header>
      <div className="metric-chart__container">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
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
              stroke="var(--color-text-muted)"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickFormatter={(val: unknown) => `${formatNumber(Number(val))}${unit}`}
              domain={[0, 100]}
            />
            <Tooltip
              contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
              itemStyle={CHART_TOOLTIP_ITEM_STYLE}
              formatter={(value: unknown) => [`${formatNumber(Number(value) || 0, 1)}${unit}`, title]}
              labelFormatter={(ts: unknown) => formatChartTooltipLabel(Number(ts), locale, range)}
              labelStyle={CHART_TOOLTIP_LABEL_STYLE}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={color}
              strokeWidth={2}
              fillOpacity={0.12}
              fill={color}
              connectNulls={false}
              isAnimationActive={false} // Disable to prevent jerky re-renders on rapid WS updates
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </article>
  );
}

export default memo(MetricChart);
