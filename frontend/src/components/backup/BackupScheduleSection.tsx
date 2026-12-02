import type { Dispatch, FormEvent, SetStateAction } from 'react';
import { fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import type { BackupSchedule } from '../../types/backup';
import { formatDateTime } from '../../utils/format';

interface BackupScheduleSectionProps {
  schedule: BackupSchedule;
  setSchedule: Dispatch<SetStateAction<BackupSchedule>>;
  saving: boolean;
  onSave: (event: FormEvent) => void;
}

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export default function BackupScheduleSection({
  schedule,
  setSchedule,
  saving,
  onSave,
}: BackupScheduleSectionProps) {
  const { dict, locale } = useI18n();

  return (
    <section id="schedule" className="ops-section">
      <div className="ops-section__head">
        <h2 className="ops-section__title">{dict.backupScheduleTitle}</h2>
      </div>
      <div className="ops-section__body">
        <form className="backup-schedule" onSubmit={onSave}>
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
                  setSchedule((s) => ({
                    ...s,
                    frequency: e.target.value as 'daily' | 'weekly',
                  }))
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
                  {WEEKDAYS.map((day) => (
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
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? dict.commonSaving : dict.backupScheduleSave}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
