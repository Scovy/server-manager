import { requestJson } from './client';

export interface AuditEvent {
  id: number;
  timestamp: string;
  user_id: number | null;
  username: string;
  action: string;
  target: string | null;
  ip_address: string | null;
  success: boolean;
}

export interface AuditLogPage {
  total: number;
  limit: number;
  offset: number;
  items: AuditEvent[];
}

export async function fetchAuditEvents(params?: {
  limit?: number;
  offset?: number;
  action?: string;
  success?: boolean;
}): Promise<AuditLogPage> {
  const url = new URL('/api/audit', window.location.origin);
  if (params?.limit) url.searchParams.set('limit', String(params.limit));
  if (params?.offset) url.searchParams.set('offset', String(params.offset));
  if (params?.action?.trim()) url.searchParams.set('action', params.action.trim());
  if (typeof params?.success === 'boolean') url.searchParams.set('success', String(params.success));
  return requestJson<AuditLogPage>(url.toString(), undefined, 'Failed to load audit log');
}
