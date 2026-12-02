import { requestJson } from './client';
import type { AlertConfig, HistoryPoint, MetricsRange } from '../types/metrics';

const BASE = '/api';

export async function fetchMetricsHistory(params?: {
  from?: string;
  to?: string;
  range?: MetricsRange;
  max_points?: number;
  limit?: number;
}): Promise<HistoryPoint[]> {
  const url = new URL(`${BASE}/metrics/history`, window.location.origin);
  if (params?.from) url.searchParams.set('from', params.from);
  if (params?.to) url.searchParams.set('to', params.to);
  if (params?.range) url.searchParams.set('range', params.range);
  if (params?.max_points) url.searchParams.set('max_points', String(params.max_points));
  if (params?.limit) url.searchParams.set('limit', String(params.limit));

  return requestJson<HistoryPoint[]>(url.toString(), undefined, 'Failed to fetch metrics history');
}

export async function fetchAlertConfig(): Promise<AlertConfig> {
  return requestJson<AlertConfig>(`${BASE}/metrics/alerts`, undefined, 'Failed to fetch alert config');
}

export async function updateAlertConfig(config: Partial<AlertConfig>): Promise<AlertConfig> {
  return requestJson<AlertConfig>(
    `${BASE}/metrics/alerts`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    },
    'Failed to update alert config',
  );
}

export async function sendTestWebhook(webhookUrl?: string): Promise<{ status: string; message: string }> {
  return requestJson<{ status: string; message: string }>(
    `${BASE}/metrics/alerts/test`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhook_url: webhookUrl }),
    },
    'Failed to deliver test webhook',
  );
}
