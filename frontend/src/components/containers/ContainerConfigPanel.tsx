import CodeMirror from '@uiw/react-codemirror';
import { yaml as yamlLang } from '@codemirror/lang-yaml';
import { fill } from '../../i18n/dictionary';
import { useI18n } from '../../i18n/LanguageProvider';
import { useResolvedTheme } from '../../theme/theme';
import type { EnvRow } from '../../utils/env';

export type { EnvRow };

interface ContainerConfigPanelProps {
  composeAvailable: boolean;
  composePath: string;
  composeText: string;
  envRows: EnvRow[];
  envNotice: string;
  dirty: boolean;
  savingCompose: boolean;
  savingEnv: boolean;
  applying: boolean;
  onComposeChange: (value: string) => void;
  onSaveCompose: () => void;
  onApplyChanges: () => void;
  onUpdateEnvRow: (id: string, field: 'key' | 'value', value: string) => void;
  onToggleEnvMask: (id: string) => void;
  onRemoveEnvRow: (id: string) => void;
  onAddEnvRow: () => void;
  onSaveEnv: () => void;
}

export default function ContainerConfigPanel({
  composeAvailable,
  composePath,
  composeText,
  envRows,
  envNotice,
  dirty,
  savingCompose,
  savingEnv,
  applying,
  onComposeChange,
  onSaveCompose,
  onApplyChanges,
  onUpdateEnvRow,
  onToggleEnvMask,
  onRemoveEnvRow,
  onAddEnvRow,
  onSaveEnv,
}: ContainerConfigPanelProps) {
  const { dict } = useI18n();
  const editorTheme = useResolvedTheme();

  return (
    <div className="containers-config-panel">
      {dirty ? (
        <div className="ops-note ops-note--warn" role="status">
          {dict.containersUnsavedChanges}
        </div>
      ) : null}

      <div className="containers-config-section">
        <div className="containers-config-section__head">
          <h3 className="ops-subhead">{dict.containersComposeTitle}</h3>
          <div className="containers-config-section__actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onSaveCompose}
              disabled={!composeAvailable || savingCompose || applying}
            >
              {savingCompose ? dict.commonSaving : dict.containersSaveCompose}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={onApplyChanges}
              disabled={!composeAvailable || savingCompose || savingEnv || applying}
            >
              {applying ? dict.containersApplyingChanges : dict.containersApplyChanges}
            </button>
          </div>
        </div>
        <p className="containers-detail__path">{composePath}</p>
        <CodeMirror
          className="containers-editor-cm"
          value={composeText}
          extensions={[yamlLang()]}
          theme={editorTheme}
          editable={composeAvailable}
          minHeight="220px"
          maxHeight="22rem"
          onChange={onComposeChange}
        />
      </div>

      <div className="containers-config-section">
        <div className="containers-config-section__head">
          <h3 className="ops-subhead">{dict.containersEnvTitle}</h3>
          <div className="containers-config-section__actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onAddEnvRow}
              disabled={!composeAvailable || savingEnv}
            >
              {dict.containersEnvAdd}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onSaveEnv}
              disabled={!composeAvailable || savingEnv || applying}
            >
              {savingEnv ? dict.commonSaving : dict.containersEnvSave}
            </button>
          </div>
        </div>

        <div className="containers-env-table">
          <div className="containers-env-table__head">
            <span>{dict.containersEnvKeyPlaceholder}</span>
            <span>{dict.containersEnvValuePlaceholder}</span>
            <span>{dict.storageColActions}</span>
          </div>
          {envRows.length === 0 ? (
            <p className="containers-env-table__empty">{envNotice || dict.containersEnvEmpty}</p>
          ) : null}
          {envRows.map((row) => (
            <div className="containers-env-table__row" key={row.id}>
              <input
                className="input"
                value={row.key}
                onChange={(e) => onUpdateEnvRow(row.id, 'key', e.target.value)}
                placeholder={dict.containersEnvKeyPlaceholder}
                aria-label={dict.containersEnvKeyPlaceholder}
                disabled={!composeAvailable}
              />
              <input
                className="input"
                type={row.isSecret && row.masked ? 'password' : 'text'}
                value={row.value}
                onChange={(e) => onUpdateEnvRow(row.id, 'value', e.target.value)}
                placeholder={dict.containersEnvValuePlaceholder}
                aria-label={dict.containersEnvValuePlaceholder}
                disabled={!composeAvailable}
              />
              <div className="containers-env-table__actions">
                {row.isSecret ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onToggleEnvMask(row.id)}
                  >
                    {row.masked ? dict.containersEnvShow : dict.containersEnvHide}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => onRemoveEnvRow(row.id)}
                  aria-label={
                    row.key
                      ? fill(dict.containersEnvRemoveVarNamed, { key: row.key })
                      : dict.containersEnvRemoveVar
                  }
                  disabled={!composeAvailable}
                >
                  {dict.containersActionRemove}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
