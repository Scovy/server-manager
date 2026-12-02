import type { RefObject } from 'react';
import { useI18n } from '../../i18n/LanguageProvider';

interface BackupRestoreSectionProps {
  fileInputRef: RefObject<HTMLInputElement | null>;
  selectedFile: File | null;
  restoring: boolean;
  onFileChange: (file: File | null) => void;
  onRequestRestore: () => void;
}

export default function BackupRestoreSection({
  fileInputRef,
  selectedFile,
  restoring,
  onFileChange,
  onRequestRestore,
}: BackupRestoreSectionProps) {
  const { dict } = useI18n();

  return (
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
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            disabled={restoring}
          />
          <button
            type="button"
            className="btn btn-danger"
            onClick={onRequestRestore}
            disabled={restoring || !selectedFile}
          >
            {restoring ? dict.backupRestoring : dict.backupRestoreBtn}
          </button>
        </div>
      </div>
    </section>
  );
}
