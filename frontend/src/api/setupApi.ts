import type {
  SetupInitializeResult,
  SetupPreflightResult,
  SetupRequest,
  SetupStatus,
} from '../types/setup';
import { parseErrorResponse } from './client';

const BASE = '/api/setup';

async function handleJson<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    throw await parseErrorResponse(res, fallback);
  }
  return res.json() as Promise<T>;
}

export async function fetchSetupStatus(): Promise<SetupStatus> {
  const res = await fetch(`${BASE}/status`);
  if (!res.ok) {
    return handleJson<SetupStatus>(res, 'Failed to fetch setup status');
  }

  const text = await res.text();
  if (!text.trim()) {
    return { initialized: false, needs_admin_setup: false };
  }

  try {
    const payload = JSON.parse(text) as Partial<SetupStatus>;
    return {
      initialized: Boolean(payload.initialized),
      needs_admin_setup: Boolean(payload.needs_admin_setup),
    };
  } catch {
    return { initialized: false, needs_admin_setup: false };
  }
}

export async function preflightSetup(payload: SetupRequest): Promise<SetupPreflightResult> {
  const res = await fetch(`${BASE}/preflight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<SetupPreflightResult>(res, 'Failed to run setup preflight');
}

export async function initializeSetup(payload: SetupRequest): Promise<SetupInitializeResult> {
  const res = await fetch(`${BASE}/initialize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<SetupInitializeResult>(res, 'Failed to initialize setup');
}
