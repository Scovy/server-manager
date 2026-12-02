import { useI18n } from '../../i18n/LanguageProvider';
import ExecTerminal from '../ExecTerminal';

interface ContainerTerminalTabProps {
  containerId: string;
  isRunning: boolean;
  shell: '/bin/sh' | '/bin/bash';
  sessionKey: number;
  onShellChange: (shell: '/bin/sh' | '/bin/bash') => void;
  onReconnect: () => void;
}

export default function ContainerTerminalTab({
  containerId,
  isRunning,
  shell,
  sessionKey,
  onShellChange,
  onReconnect,
}: ContainerTerminalTabProps) {
  const { dict } = useI18n();

  return (
    <div className="containers-terminal-panel" role="tabpanel">
      {!isRunning ? (
        <p className="ops-empty">{dict.containersTerminalStopped}</p>
      ) : (
        <>
          <div className="containers-terminal-panel__bar">
            <label className="containers-toggle" htmlFor="terminal-shell-select">
              {dict.containersTerminalShell}
              <select
                id="terminal-shell-select"
                className="input containers-terminal-panel__select"
                value={shell}
                onChange={(e) => onShellChange(e.target.value as '/bin/sh' | '/bin/bash')}
              >
                <option value="/bin/sh">/bin/sh</option>
                <option value="/bin/bash">/bin/bash</option>
              </select>
            </label>
            <button type="button" className="btn btn-secondary" onClick={onReconnect}>
              {dict.containersTerminalReconnect}
            </button>
          </div>
          <ExecTerminal containerId={containerId} shell={shell} sessionKey={sessionKey} />
        </>
      )}
    </div>
  );
}
