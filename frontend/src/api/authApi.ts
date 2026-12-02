import type {
  AuthSuccessResponse,
  AuthUser,
  InitialAdminCreateRequest,
  LoginRequest,
  LoginResponse,
  TwoFactorSetupResponse,
  TwoFactorVerifyResponse,
} from '../types/auth';
import { extractErrorMessage } from './client';

const BASE = '/api/auth';
const ACCESS_TOKEN_STORAGE_KEY = 'homelab_access_token';
export const SESSION_ENDED = 'homelab:session-ended';
let pendingRefresh: Promise<AuthSuccessResponse | null> | undefined;
let sessionGeneration = 0;

class HttpStatusError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseJson<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new HttpStatusError(res.status, extractErrorMessage(payload, fallback));
  }
  return res.json() as Promise<T>;
}

function authHeader(): HeadersInit {
  const token = getStoredAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function isTokenUsable(token: string | null, leewaySeconds = 30): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(window.atob(normalized)) as { exp?: unknown };
    if (typeof decoded.exp !== 'number') return false;
    return decoded.exp - leewaySeconds > Date.now() / 1000;
  } catch {
    return false;
  }
}

export function getStoredAccessToken(): string | null {
  return window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
}

export function setStoredAccessToken(token: string): void {
  window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
}

export function clearStoredAccessToken(): void {
  window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
}

export async function login(payload: LoginRequest): Promise<LoginResponse> {
  const res = await fetch(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await parseJson<LoginResponse>(res, 'Failed to sign in.');
  if (data.status === 'ok') {
    // Invalidate any stale in-flight refresh from before login so its 401
    // cannot clear the freshly established session.
    sessionGeneration++;
    setStoredAccessToken(data.access_token);
  }
  return data;
}

export async function createInitialAdmin(
  payload: InitialAdminCreateRequest,
): Promise<AuthSuccessResponse> {
  const res = await fetch(`${BASE}/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const data = await parseJson<AuthSuccessResponse>(
    res,
    'Failed to create the initial admin account.',
  );
  sessionGeneration++;
  setStoredAccessToken(data.access_token);
  return data;
}

export function refreshSession(): Promise<AuthSuccessResponse | null> {
  const gen = sessionGeneration;
  pendingRefresh ??= requestRefresh(gen).finally(() => {
    pendingRefresh = undefined;
  });
  return pendingRefresh;
}

async function requestRefresh(generation: number): Promise<AuthSuccessResponse | null> {
  const res = await fetch(`${BASE}/refresh`, {
    method: 'POST',
    credentials: 'include',
  });

  if (generation !== sessionGeneration) return null;
  if (res.status === 401) {
    clearStoredAccessToken();
    window.dispatchEvent(new Event(SESSION_ENDED));
    return null;
  }

  const data = await parseJson<AuthSuccessResponse>(res, 'Failed to refresh session.');
  if (generation !== sessionGeneration) return null;
  setStoredAccessToken(data.access_token);
  return data;
}

export async function authenticatedFetch(
  url: string | URL,
  init: RequestInit = {},
): Promise<Response> {
  if (new URL(url, window.location.href).origin !== window.location.origin) {
    throw new Error('Management requests must use the panel origin.');
  }
  const send = (token: string | null) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };
  const generation = sessionGeneration;
  const token = getStoredAccessToken();
  const response = await send(token);
  if (response.status !== 401 || init.signal?.aborted) return response;
  if (generation !== sessionGeneration) return response;

  const current = getStoredAccessToken();
  const renewed =
    current && current !== token ? current : (await refreshSession())?.access_token;
  return renewed ? send(renewed) : response;
}

export async function openAdminSocket(path: string, signal: AbortSignal): Promise<WebSocket> {
  let accessToken = getStoredAccessToken();
  if (!isTokenUsable(accessToken)) {
    const session = await refreshSession();
    signal.throwIfAborted();
    if (!session) throw new Error('Sign in to connect.');
    accessToken = session.access_token;
  } else {
    signal.throwIfAborted();
  }
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error('Invalid stream origin.');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url, ['homelab.v1', accessToken!]);
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const res = await fetch(`${BASE}/me`, {
    headers: {
      ...authHeader(),
    },
    credentials: 'include',
  });
  return parseJson<AuthUser>(res, 'Failed to fetch current user.');
}

export async function restoreSession(): Promise<AuthUser | null> {
  const existingToken = getStoredAccessToken();
  if (existingToken) {
    try {
      return await fetchCurrentUser();
    } catch (err) {
      if (err instanceof HttpStatusError && (err.status === 401 || err.status === 403)) {
        clearStoredAccessToken();
      } else {
        // Transient network / 503 error — keep stored token and try refresh gracefully.
        const refreshed = await refreshSession().catch(() => null);
        return refreshed?.user ?? null;
      }
    }
  }

  const refreshed = await refreshSession().catch(() => null);
  return refreshed?.user ?? null;
}

export async function logout(): Promise<void> {
  sessionGeneration++;
  try {
    await fetch(`${BASE}/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } finally {
    clearStoredAccessToken();
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
}

export async function setupTwoFactor(password?: string): Promise<TwoFactorSetupResponse> {
  const res = await authenticatedFetch(`${BASE}/2fa/setup`, {
    method: 'POST',
    headers: password ? { 'Content-Type': 'application/json' } : undefined,
    credentials: 'include',
    body: password ? JSON.stringify({ password }) : undefined,
  });
  return parseJson<TwoFactorSetupResponse>(res, 'Failed to setup two-factor authentication.');
}

export async function verifyTwoFactor(code: string): Promise<TwoFactorVerifyResponse> {
  const res = await authenticatedFetch(`${BASE}/2fa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'include',
    body: JSON.stringify({ code }),
  });
  const data = await parseJson<TwoFactorVerifyResponse>(res, 'Failed to verify two-factor code.');
  if (data.access_token) {
    sessionGeneration++;
    setStoredAccessToken(data.access_token);
  }
  return data;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<AuthSuccessResponse> {
  const res = await authenticatedFetch(`${BASE}/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
  const data = await parseJson<AuthSuccessResponse>(res, 'Failed to change password');
  if (data.access_token) {
    sessionGeneration++;
    setStoredAccessToken(data.access_token);
  }
  return data;
}

export async function disableTwoFactor(
  password: string,
  code: string,
): Promise<AuthSuccessResponse> {
  const res = await authenticatedFetch(`${BASE}/2fa/disable`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, code }),
  });
  const data = await parseJson<AuthSuccessResponse>(res, 'Failed to disable 2FA');
  if (data.access_token) {
    sessionGeneration++;
    setStoredAccessToken(data.access_token);
  }
  return data;
}

export async function regenerateRecoveryCodes(
  password: string,
  code: string,
): Promise<string[]> {
  const res = await authenticatedFetch(`${BASE}/2fa/recovery-codes/regenerate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password, code }),
  });
  const data = await parseJson<{ recovery_codes: string[] }>(
    res,
    'Failed to regenerate recovery codes',
  );
  return data.recovery_codes;
}
