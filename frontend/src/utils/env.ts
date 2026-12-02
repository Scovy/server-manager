/** Shared .env parsing, serialization, and secret-key classification utilities. */

export interface EnvRow {
  id: string;
  key: string;
  value: string;
  isSecret: boolean;
  masked: boolean;
}

const SECRET_KEY_PATTERN = /(pass|secret|token|key|pwd|auth|credential|private)/i;

export function createEnvRowId(): string {
  return `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERN.test(key.trim());
}

export function parseEnvRows(content: string): EnvRow[] {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      const key = line.slice(0, index).trim();
      const value = line.slice(index + 1);
      const secret = isSecretKey(key);
      return {
        id: createEnvRowId(),
        key,
        value,
        isSecret: secret,
        masked: secret,
      };
    });
}

export function serializeEnvRows(rows: EnvRow[]): string {
  if (rows.length === 0) return '';
  const lines = rows
    .map((row) => `${row.key.trim()}=${row.value}`)
    .filter((line) => !line.startsWith('='));
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

export function serializeEnvMap(env: Record<string, string>): string {
  const entries = Object.entries(env);
  if (entries.length === 0) return '';
  return entries.map(([key, value]) => `${key}=${value}`).join('\n');
}

export function parseEnvMap(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index <= 0) {
      throw new Error(`Invalid env line: ${trimmed}`);
    }
    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1);
    result[key] = value;
  }
  return result;
}
