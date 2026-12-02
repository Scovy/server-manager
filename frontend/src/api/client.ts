import { authenticatedFetch } from './authApi';

interface FastApiValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
}

/**
 * Extract a human-readable error message from any FastAPI / backend error payload.
 * Handles string details, FastAPI 422 validation arrays, and structured objects
 * without ever coercing objects into "[object Object]".
 */
export function extractErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object') return fallback;

  const record = payload as { detail?: unknown; message?: unknown };
  const detail = record.detail;

  if (typeof detail === 'string' && detail.trim()) {
    return detail;
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const formatted = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return '';
        const issue = item as FastApiValidationIssue;
        const field = Array.isArray(issue.loc)
          ? issue.loc.filter((part) => part !== 'body' && part !== 'query').join('.')
          : '';
        if (field && issue.msg) return `${field}: ${issue.msg}`;
        return issue.msg ?? '';
      })
      .filter(Boolean);
    if (formatted.length > 0) return formatted.join('; ');
  }

  if (detail && typeof detail === 'object') {
    const nested = detail as {
      message?: unknown;
      preflight?: { errors?: Array<{ message?: string }> };
    };
    if (typeof nested.message === 'string' && nested.message.trim()) {
      return nested.message;
    }
    const firstPreflight = nested.preflight?.errors?.[0]?.message;
    if (typeof firstPreflight === 'string' && firstPreflight.trim()) {
      return firstPreflight;
    }
  }

  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message;
  }

  return fallback;
}

export async function parseErrorResponse(res: Response, fallback: string): Promise<Error> {
  const payload = await res.json().catch(() => ({}));
  return new Error(extractErrorMessage(payload, fallback));
}

export async function requestJson<T>(
  url: string | URL,
  init: RequestInit | undefined,
  fallbackError: string,
): Promise<T> {
  const res = await authenticatedFetch(url, init);
  if (!res.ok) {
    throw await parseErrorResponse(res, fallbackError);
  }
  return res.json() as Promise<T>;
}
