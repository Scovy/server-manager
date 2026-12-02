export interface BackupItem {
  filename: string;
  size_bytes: number;
  updated_at: string;
}

export interface BackupRestoreResult {
  status: string;
  message: string;
  restored: {
    database: boolean;
    apps_dir: boolean;
    config_files: string[];
    volumes: string[];
  };
}

export interface BackupSchedule {
  enabled: boolean;
  mode: 'config' | 'full';
  frequency: 'daily' | 'weekly';
  day_of_week: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
  hour_utc: number;
  retention_count: number;
  last_run_at: string | null;
  last_status: string | null;
}
