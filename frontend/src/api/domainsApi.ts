import { requestJson } from './client';
import type { DomainsOverview } from '../types/domains';

const BASE = '/api/domains';

export async function fetchDomainsOverview(liveChecks = false): Promise<DomainsOverview> {
  const params = new URLSearchParams();
  if (liveChecks) {
    params.set('live_checks', 'true');
  }
  const query = params.toString();
  const url = query ? `${BASE}?${query}` : BASE;
  return requestJson<DomainsOverview>(url, undefined, 'Failed to fetch domains overview');
}

export async function syncDomainRoutes(): Promise<{ status: string; message: string }> {
  return requestJson<{ status: string; message: string }>(
    `${BASE}/sync`,
    { method: 'POST' },
    'Failed to sync domain routes',
  );
}
