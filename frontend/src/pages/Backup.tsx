import { useEffect, useState } from 'react';
import {
  exportConfigBackup,
  exportFullBackup,
  fetchBackups,
  importConfigBackup,
  removeBackup,
} from '../api/backupApi';
import type { BackupItem } from '../types/backup';
import './Backup.css';

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '-';

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  const decimals = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(decimals)} ${units[unitIndex]}`;
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleString();
}

export default function Backup() {
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function loadBackups() {
    setLoading(true);
    setError('');
    try {
      const payload = await fetchBackups();
      setBackups(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load backups');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBackups();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function handleCreateBackup(mode: 'config' | 'full') {
    setExporting(true);
    setError('');
    setMessage('');
    try {
      const payload = mode === 'full' ? await exportFullBackup() : await exportConfigBackup();
      const { blob, filename } = payload;
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);

      setMessage(
        mode === 'full'
          ? `Full backup created (including Docker volumes): ${filename}`
          : `Config backup created: ${filename}`,
      );
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup');
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteBackup(filename: string) {
    if (!window.confirm(`Delete backup ${filename}?`)) return;

    setError('');
    setMessage('');
    try {
      await removeBackup(filename);
      setMessage(`Backup deleted: ${filename}`);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete backup');
    }
  }

  async function handleRestoreBackup() {
    if (!selectedFile) {
      setError('Choose a backup file first.');
      return;
    }

    const confirmed = window.confirm(
      'Restore configuration from this backup? Existing DB and app config files will be replaced.',
    );
    if (!confirmed) return;

    setRestoring(true);
    setError('');
    setMessage('');
    try {
      const payload = await importConfigBackup(selectedFile);
      setMessage(payload.message);
      setSelectedFile(null);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore backup');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">Backup</h1>
        <p className="ops-head__lede">
          Create config-only or full snapshots (config + Docker volumes)
        </p>
      </div>

      <div className="ops-toolbar">
        <button className="btn btn-secondary" onClick={() => void loadBackups()} disabled={loading}>
          Refresh
        </button>
        <button
          className="btn btn-primary"
          onClick={() => void handleCreateBackup('config')}
          disabled={exporting}
        >
          {exporting ? 'Creating...' : 'Create Config Backup'}
        </button>
        <button
          className="btn btn-primary"
          onClick={() => void handleCreateBackup('full')}
          disabled={exporting}
        >
          {exporting ? 'Creating...' : 'Create Full Backup'}
        </button>
      </div>

      {error ? (
        <div className="ops-note ops-note--error" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="ops-note ops-note--ok" role="status">
          {message}
        </div>
      ) : null}

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">Restore From File</h2>
        </div>
        <div className="ops-section__body">
          <p className="ops-section__hint">
            Upload a previously exported backup archive (`.tar.gz`) from your local machine.
          </p>
          <div className="backup-restore">
            <input
              className="input"
              type="file"
              accept=".tar.gz,application/gzip"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
            />
            <button
              className="btn btn-danger"
              onClick={() => void handleRestoreBackup()}
              disabled={restoring || !selectedFile}
            >
              {restoring ? 'Restoring...' : 'Restore Backup'}
            </button>
          </div>
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">Available Backups</h2>
        </div>
        <div className="ops-section__body">
          <div className="ops-scroll" role="region" aria-label="Backups table" tabIndex={0}>
            <table className="ops-table backup-table">
              <thead>
                <tr>
                  <th scope="col">Filename</th>
                  <th scope="col">Size</th>
                  <th scope="col">Updated</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {backups.map((backup) => (
                  <tr key={backup.filename}>
                    <td>{backup.filename}</td>
                    <td>{formatBytes(backup.size_bytes)}</td>
                    <td>{formatDate(backup.updated_at)}</td>
                    <td>
                      <button
                        className="btn btn-danger"
                        onClick={() => void handleDeleteBackup(backup.filename)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!loading && backups.length === 0 ? (
            <p className="ops-empty">No backups found.</p>
          ) : null}
          {loading ? <p className="ops-empty">Loading backups...</p> : null}
        </div>
      </section>
    </div>
  );
}
