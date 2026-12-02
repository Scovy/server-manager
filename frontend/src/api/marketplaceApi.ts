import { requestJson } from './client';
import type {
  InstalledApp,
  MarketplaceDeployRequest,
  MarketplaceDeployResult,
  MarketplacePreflightRequest,
  MarketplacePreflightResult,
  MarketplaceTemplate,
} from '../types/marketplace';

const BASE = '/api/marketplace';

export async function fetchMarketplaceTemplates(
  category: string,
  search: string,
): Promise<MarketplaceTemplate[]> {
  const params = new URLSearchParams();
  if (category.trim()) params.set('category', category.trim());
  if (search.trim()) params.set('search', search.trim());

  const query = params.toString();
  const url = query ? `${BASE}?${query}` : BASE;
  return requestJson<MarketplaceTemplate[]>(url, undefined, 'Failed to fetch marketplace templates');
}

export async function fetchMarketplaceTemplate(templateId: string): Promise<MarketplaceTemplate> {
  return requestJson<MarketplaceTemplate>(
    `${BASE}/${templateId}`,
    undefined,
    'Failed to fetch marketplace template',
  );
}

export async function deployMarketplaceTemplate(
  payload: MarketplaceDeployRequest,
): Promise<MarketplaceDeployResult> {
  return requestJson<MarketplaceDeployResult>(
    `${BASE}/deploy`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to deploy marketplace template',
  );
}

export async function preflightMarketplaceTemplate(
  payload: MarketplacePreflightRequest,
): Promise<MarketplacePreflightResult> {
  return requestJson<MarketplacePreflightResult>(
    `${BASE}/preflight`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to validate deployment',
  );
}

export async function fetchInstalledApps(): Promise<InstalledApp[]> {
  return requestJson<InstalledApp[]>(`${BASE}/installed`, undefined, 'Failed to fetch installed apps');
}

export async function removeInstalledApp(
  appName: string,
  purgeFiles = false,
): Promise<{ status: string; message: string }> {
  const params = new URLSearchParams();
  if (purgeFiles) params.set('purge_files', 'true');
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return requestJson<{ status: string; message: string }>(
    `${BASE}/installed/${encodeURIComponent(appName)}${suffix}`,
    { method: 'DELETE' },
    'Failed to remove installed app',
  );
}

export async function updateInstalledApp(appName: string): Promise<{ status: string; output: string }> {
  return requestJson<{ status: string; output: string }>(
    `${BASE}/installed/${encodeURIComponent(appName)}/update`,
    { method: 'POST' },
    'Failed to update installed app',
  );
}

export async function deployCustomCompose(payload: {
  app_name: string;
  compose_yaml: string;
  env: Record<string, string>;
  host_port?: number | null;
}): Promise<MarketplaceDeployResult> {
  return requestJson<MarketplaceDeployResult>(
    `${BASE}/custom`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to deploy custom stack',
  );
}
