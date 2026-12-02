import { type FormEvent, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import {
  downloadBackup,
  exportConfigBackup,
  exportFullBackup,
  fetchBackups,
  fetchBackupSchedule,
  importConfigBackup,
  removeBackup,
  updateBackupSchedule,
} from '../api/backupApi';
import ConfirmDialog from '../components/ConfirmDialog';
import { fill } from '../i18n/dictionary';
import { useI18n } from '../i18n/LanguageProvider';
import type { BackupItem, BackupSchedule } from '../types/backup';
import { formatBytes, formatDateTime, triggerBlobDownload } from '../utils/format';
import './Backup.css';

const DEFAULT_SCHEDULE: BackupSchedule = {
  enabled: false,
  mode: 'config',
  frequency: 'daily',
  day_of_week: 'sun',
  hour_utc: 3,
  retention_count: 7,
  last_run_at: null,
  last_status: null,
};

export default function Backup() {
  const { dict, locale } = useI18n();
  const queryClient = useContext(QueryClientContext);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportMode, setExportMode] = useState<'config' | 'full' | null>(null);
  const [downloadingFilename, setDownloadingFilename] = useState('');
  const [deletingFilename, setDeletingFilename] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [schedule, setSchedule] = useState<BackupSchedule>(DEFAULT_SCHEDULE);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listRes, schedRes] = await Promise.allSettled([
        fetchBackups(),
        fetchBackupSchedule(),
      ]);
      if (listRes.status === 'fulfilled') {
        setBackups(listRes.value);
      } else {
        setError(listRes.reason instanceof Error ? listRes.reason.message : 'Failed to load backups');
      }
      if (schedRes.status === 'fulfilled' && schedRes.value) {
        setSchedule(schedRes.value);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleSaveSchedule(event: FormEvent) {
    event.preventDefault();
    setSavingSchedule(true);
    setError('');
    setMessage('');
    try {
      const saved = await updateBackupSchedule({
        enabled: schedule.enabled,
        mode: schedule.mode,
        frequency: schedule.frequency,
        day_of_week: schedule.day_of_week,
        hour_utc: schedule.hour_utc,
        retention_count: schedule.retention_count,
      });
      setSchedule(saved);
      setMessage(dict.backupScheduleSaved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save schedule');
    } finally {
      setSavingSchedule(false);
    }
  }

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  async function handleCreateBackup(mode: 'config' | 'full') {
    setExportMode(mode);
    setError('');
    setMessage('');
    try {
      const payload = mode === 'full' ? await exportFullBackup() : await exportConfigBackup();
      triggerBlobDownload(payload.blob, payload.filename);
      setMessage(fill(dict.backupCreatedNotice, { filename: payload.filename }));
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup');
    } finally {
      setExportMode(null);
    }
  }

  async function handleDownloadBackup(filename: string) {
    setDownloadingFilename(filename);
    setError('');
    try {
      const payload = await downloadBackup(filename);
      triggerBlobDownload(payload.blob, payload.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download backup');
    } finally {
      setDownloadingFilename('');
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    const filename = pendingDelete;
    setDeletingFilename(filename);
    setError('');
    setMessage('');
    try {
      await removeBackup(filename);
      setMessage(fill(dict.backupRemovedNotice, { filename }));
      setPendingDelete(null);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete backup');
      setPendingDelete(null);
    } finally {
      setDeletingFilename('');
    }
  }

  async function handleConfirmRestore() {
    if (!selectedFile) return;

    setRestoring(true);
    setError('');
    setMessage('');
    try {
      const payload = await importConfigBackup(selectedFile);
      setMessage(payload.message);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setConfirmRestoreOpen(false);
      await loadBackups();
      if (queryClient) {
        await queryClient.invalidateQueries();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore backup');
      setConfirmRestoreOpen(false);
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="ops-page">
      <div className="ops-head">
        <h1 className="ops-head__title">{dict.backupTitle}</h1>
        <p className="ops-head__lede">{dict.backupSubtitle}</p>
      </div>

      <div className="ops-toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadBackups()}
          disabled={loading}
        >
          {loading ? dict.commonRefreshing : dict.commonRefresh}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleCreateBackup('config')}
          disabled={exportMode !== null}
        >
          {exportMode === 'config' ? dict.backupCreatingConfig : dict.backupCreateConfig}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleCreateBackup('full')}
          disabled={exportMode !== null}
        >
          {exportMode === 'full' ? dict.backupCreatingFull : dict.backupCreateFull}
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

      <section id="schedule" className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.backupScheduleTitle}</h2>
        </div>
        <div className="ops-section__body">
          <form className="backup-schedule" onSubmit={(e) => void handleSaveSchedule(e)}>
            <label className="backup-schedule__toggle">
              <input
                type="checkbox"
                checked={schedule.enabled}
                onChange={(e) => setSchedule((s) => ({ ...s, enabled: e.target.checked }))}
              />
              <span>{dict.backupScheduleEnable}</span>
            </label>

            <div className="backup-schedule__grid">
              <label>
                <span className="label">{dict.backupScheduleMode}</span>
                <select
                  className="input"
                  value={schedule.mode}
                  onChange={(e) =>
                    setSchedule((s) => ({ ...s, mode: e.target.value as 'config' | 'full' }))
                  }
                >
                  <option value="config">{dict.backupScheduleModeConfig}</option>
                  <option value="full">{dict.backupScheduleModeFull}</option>
                </select>
              </label>

              <label>
                <span className="label">{dict.backupScheduleFreq}</span>
                <select
                  className="input"
                  value={schedule.frequency}
                  onChange={(e) =>
                    setSchedule((s) => ({ ...s, frequency: e.target.value as 'daily' | 'weekly' }))
                  }
                >
                  <option value="daily">{dict.backupScheduleDaily}</option>
                  <option value="weekly">{dict.backupScheduleWeekly}</option>
                </select>
              </label>

              {schedule.frequency === 'weekly' ? (
                <label>
                  <span className="label">{dict.backupScheduleDay}</span>
                  <select
                    className="input"
                    value={schedule.day_of_week}
                    onChange={(e) =>
                      setSchedule((s) => ({
                        ...s,
                        day_of_week: e.target.value as BackupSchedule['day_of_week'],
                      }))
                    }
                  >
                    {(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => (
                      <option key={day} value={day}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label>
                <span className="label">{dict.backupScheduleHour}</span>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={23}
                  value={schedule.hour_utc}
                  onChange={(e) =>
                    setSchedule((s) => ({
                      ...s,
                      hour_utc: Math.max(0, Math.min(23, Number(e.target.value) || 0)),
                    }))
                  }
                />
              </label>

              <label>
                <span className="label">{dict.backupScheduleRetention}</span>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={90}
                  value={schedule.retention_count}
                  onChange={(e) =>
                    setSchedule((s) => ({
                      ...s,
                      retention_count: Math.max(1, Math.min(90, Number(e.target.value) || 1)),
                    }))
                  }
                />
              </label>
            </div>

            <div className="backup-schedule__footer">
              {schedule.last_run_at ? (
                <p className="ops-section__hint">
                  {fill(dict.backupScheduleLastRun, {
                    time: formatDateTime(schedule.last_run_at, locale),
                    status: schedule.last_status ?? 'ok',
                  })}
                </p>
              ) : (
                <span />
              )}
              <button type="submit" className="btn btn-primary" disabled={savingSchedule}>
                {savingSchedule ? dict.commonSaving : dict.backupScheduleSave}
              </button>
            </div>
          </form>
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.backupRestoreTitle}</h2>
        </div>
        <div className="ops-section__body">
          <p className="ops-section__hint">{dict.backupRestoreHelp}</p>
          <div className="backup-restore">
            <input
              ref={fileInputRef}
              className="input"
              type="file"
              accept=".tar.gz,application/gzip"
              onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
              disabled={restoring}
            />
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => setConfirmRestoreOpen(true)}
              disabled={restoring || !selectedFile}
            >
              {restoring ? dict.backupRestoring : dict.backupRestoreBtn}
            </button>
          </div>
        </div>
      </section>

      <section className="ops-section">
        <div className="ops-section__head">
          <h2 className="ops-section__title">{dict.backupAvailableTitle}</h2>
        </div>
        <div className="ops-section__body">
          <div className="ops-scroll" role="region" aria-label={dict.backupTableAria} tabIndex={0}>
            <table className="ops-table backup-table">
              <thead>
                <tr>
                  <th scope="col">{dict.backupColFilename}</th>
                  <th scope="col">{dict.backupColSize}</th>
                  <th scope="col">{dict.backupColUpdated}</th>
                  <th scope="col">{dict.backupColActions}</th>
                </tr>
              </thead>
              <tbody>
                {backups.map((backup) => (
                  <tr key={backup.filename}>
                    <td className="backup-table__filename">{backup.filename}</td>
                    <td>{formatBytes(backup.size_bytes, locale)}</td>
                    <td>{formatDateTime(backup.updated_at, locale)}</td>
                    <td>
                      <div className="backup-table__actions">
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void handleDownloadBackup(backup.filename)}
                          disabled={downloadingFilename === backup.filename || deletingFilename === backup.filename}
                        >
                          {dict.commonDownload}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => setPendingDelete(backup.filename)}
                          disabled={deletingFilename === backup.filename}
                        >
                          {dict.commonDelete}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!loading && backups.length === 0 ? (
            <p className="ops-empty">{dict.backupNoBackups}</p>
          ) : null}
          {loading && backups.length === 0 ? <p className="ops-empty">{dict.backupLoading}</p> : null}
        </div>
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete ? fill(dict.backupDeleteTitle, { filename: pendingDelete }) : ''}
        description={dict.backupDeleteDesc}
        confirmLabel={dict.commonDelete}
        cancelLabel={dict.commonCancel}
        danger
        busy={deletingFilename !== ''}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={confirmRestoreOpen && selectedFile !== null}
        title={
          selectedFile ? fill(dict.backupRestoreConfirmTitle, { filename: selectedFile.name }) : ''
        }
        description={dict.backupRestoreConfirmDesc}
        confirmLabel={dict.backupRestoreBtn}
        cancelLabel={dict.commonCancel}
        danger
        busy={restoring}
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => setConfirmRestoreOpen(false)}
      />
    </div>
  );
}
