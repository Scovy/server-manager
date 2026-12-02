import { authenticatedFetch } from './authApi';
import { parseErrorResponse, requestJson } from './client';
import type { BackupItem, BackupRestoreResult, BackupSchedule } from '../types/backup';

const BASE = '/api/backup';

function parseFilenameFromHeader(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const filenameMatch = headerValue.match(/filename="?([^";]+)"?/i);
  return filenameMatch ? filenameMatch[1] : null;
}

async function exportBackup(mode: 'config' | 'full'): Promise<{ blob: Blob; filename: string }> {
  const res = await authenticatedFetch(`${BASE}/export?mode=${mode}`, { method: 'POST' });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to export backup');
  }
  const blob = await res.blob();
  const filename =
    parseFilenameFromHeader(res.headers.get('content-disposition')) || `${mode}-backup.tar.gz`;
  return { blob, filename };
}

export function exportConfigBackup(): Promise<{ blob: Blob; filename: string }> {
  return exportBackup('config');
}

export function exportFullBackup(): Promise<{ blob: Blob; filename: string }> {
  return exportBackup('full');
}

export async function downloadBackup(filename: string): Promise<{ blob: Blob; filename: string }> {
  const res = await authenticatedFetch(`${BASE}/${encodeURIComponent(filename)}`);
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to download backup');
  }
  const blob = await res.blob();
  return {
    blob,
    filename: parseFilenameFromHeader(res.headers.get('content-disposition')) || filename,
  };
}

export async function fetchBackups(): Promise<BackupItem[]> {
  return requestJson<BackupItem[]>(`${BASE}/list`, undefined, 'Failed to list backups');
}

export async function removeBackup(filename: string): Promise<void> {
  await requestJson<{ status: string }>(
    `${BASE}/${encodeURIComponent(filename)}`,
    { method: 'DELETE' },
    'Failed to delete backup',
  );
}

export async function importConfigBackup(file: File): Promise<BackupRestoreResult> {
  return requestJson<BackupRestoreResult>(
    `${BASE}/import`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/gzip',
        'X-Backup-Filename': file.name,
      },
      body: file,
    },
    'Failed to restore backup',
  );
}

export async function fetchBackupSchedule(): Promise<BackupSchedule> {
  return requestJson<BackupSchedule>(
    `${BASE}/schedule`,
    undefined,
    'Failed to load backup schedule',
  );
}

export async function updateBackupSchedule(
  payload: Omit<BackupSchedule, 'last_run_at' | 'last_status'>,
): Promise<BackupSchedule> {
  return requestJson<BackupSchedule>(
    `${BASE}/schedule`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to update backup schedule',
  );
}
