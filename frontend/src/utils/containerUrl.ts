import type { ContainerDetail } from '../types/containers';
import { resolveAppUrl } from './format';

export function statusBadgeClass(status: string): string {
  if (status === 'running') return 'badge-success';
  if (status === 'paused' || status === 'restarting') return 'badge-warning';
  return 'badge-danger';
}

export function formatPublishedPorts(ports: Record<string, unknown>): string[] {
  const entries: string[] = [];
  for (const [containerSpec, binding] of Object.entries(ports)) {
    if (!Array.isArray(binding) || binding.length === 0) continue;
    for (const item of binding) {
      if (!item || typeof item !== 'object') continue;
      const hostPort = (item as { HostPort?: string }).HostPort;
      const hostIp = (item as { HostIp?: string }).HostIp;
      if (!hostPort) continue;
      const prefix = hostIp && hostIp !== '0.0.0.0' && hostIp !== '::' ? `${hostIp}:` : '';
      entries.push(`${prefix}${hostPort} -> ${containerSpec}`);
    }
  }
  return entries;
}

export function resolveContainerUrl(
  container: ContainerDetail | null,
  appUrlsByContainer: Record<string, string>,
): string | null {
  if (!container) return null;

  const normalizedName = container.name.startsWith('/') ? container.name.slice(1) : container.name;
  const marketplaceUrl = appUrlsByContainer[normalizedName];
  if (marketplaceUrl) {
    return resolveAppUrl(marketplaceUrl);
  }

  const preferredContainerPorts = [80, 8080, 3000, 8096, 9000, 5000];
  const candidates: Array<{ containerPort: number; hostPort: number; hostIp: string }> = [];
  const ports = container.ports as Record<string, unknown>;

  for (const [containerSpec, binding] of Object.entries(ports)) {
    if (!Array.isArray(binding) || binding.length === 0) continue;

    const [containerPortRaw] = containerSpec.split('/');
    const containerPort = Number(containerPortRaw);
    if (!Number.isInteger(containerPort)) continue;

    for (const item of binding) {
      if (!item || typeof item !== 'object') continue;
      const hostPortRaw = (item as { HostPort?: string }).HostPort;
      const hostIpRaw = (item as { HostIp?: string }).HostIp;
      const hostPort = Number(hostPortRaw);
      if (!Number.isInteger(hostPort)) continue;
      candidates.push({
        containerPort,
        hostPort,
        hostIp: hostIpRaw || '',
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aIndex = preferredContainerPorts.indexOf(a.containerPort);
    const bIndex = preferredContainerPorts.indexOf(b.containerPort);
    const aScore = aIndex === -1 ? 999 : aIndex;
    const bScore = bIndex === -1 ? 999 : bIndex;
    if (aScore !== bScore) return aScore - bScore;
    return a.hostPort - b.hostPort;
  });

  const selected = candidates[0];
  const host =
    selected.hostIp && selected.hostIp !== '0.0.0.0' && selected.hostIp !== '::'
      ? selected.hostIp
      : window.location.hostname;

  return `${window.location.protocol}//${host}:${selected.hostPort}`;
}
