/** Shared locale-aware formatting and URL resolution utilities. */

export function formatBytes(bytes: number, locale = 'en-US'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: idx === 0 ? 0 : 1,
    minimumFractionDigits: idx === 0 ? 0 : 1,
  }).format(value);
  return `${formatted} ${units[idx]}`;
}

export function formatDateTime(iso: string | null | undefined, locale = 'en-US'): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(parsed);
}

export function formatDate(iso: string | null | undefined, locale = 'en-US'): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parsed);
}

/**
 * Rewrite loopback hosts (127.0.0.1 / localhost) in backend-generated app URLs
 * to the panel's current browser hostname so "Open App" works over LAN.
 */
export function resolveAppUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      window.location.hostname &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      parsed.hostname = window.location.hostname;
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Defer revoke so Firefox/Safari finish initiating the download cleanly.
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/** Return true for LAN IP addresses, loopback, or local-only hostnames. */
export function isLocalDomain(domain: string | null | undefined): boolean {
  if (!domain) return true;
  const host = domain.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan') ||
    host.endsWith('.home.arpa') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

/**
 * Strip raw Docker/internal socket URLs from backend error strings before
 * rendering them in the UI.
 */
export function sanitizeDetail(detail: string): string {
  const withoutUrls = detail
    .replace(/\b(?:https?|http\+docker|unix|docker|ws|tcp):\/\/\S+/gi, '(see server logs)')
    .trim();
  return withoutUrls.length > 140 ? `${withoutUrls.slice(0, 137)}…` : withoutUrls;
}
