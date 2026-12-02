import { describe, expect, it } from 'vitest';
import { extractErrorMessage, parseErrorResponse } from '../api/client';
import { resolveAppUrl } from '../utils/format';

describe('extractErrorMessage & parseErrorResponse', () => {
  it('returns plain detail string', async () => {
    const res = new Response(JSON.stringify({ detail: 'Invalid credentials' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
    expect((await parseErrorResponse(res, 'Fallback')).message).toBe('Invalid credentials');
  });

  it('formats FastAPI 422 validation error arrays cleanly', () => {
    const msg = extractErrorMessage(
      {
        detail: [
          { loc: ['body', 'host_port'], msg: 'Input should be <= 65535' },
          { loc: ['body', 'app_name'], msg: 'Field required' },
        ],
      },
      'Fallback',
    );
    expect(msg).toBe('host_port: Input should be <= 65535; app_name: Field required');
  });

  it('extracts message from nested detail objects', () => {
    expect(
      extractErrorMessage({ detail: { message: 'Volume is still mounted' } }, 'Fallback'),
    ).toBe('Volume is still mounted');
  });

  it('returns fallback when response body is not JSON', async () => {
    const res = new Response('<html>502 Bad Gateway</html>', { status: 502 });
    expect((await parseErrorResponse(res, 'Request failed')).message).toBe('Request failed');
  });
});

describe('resolveAppUrl', () => {
  it('keeps explicit public URLs intact', () => {
    expect(resolveAppUrl('https://dozzle.dev.scovy.vip')).toBe('https://dozzle.dev.scovy.vip/');
  });

  it('rewrites localhost URLs to the current browser hostname', () => {
    const resolved = resolveAppUrl('http://localhost:8080/ui');
    expect(resolved).toContain(':8080/ui');
    expect(resolved).toContain(window.location.hostname);
  });
});
