import { useEffect, useRef, useState } from 'react';
import { EventSource } from 'eventsource';
import { authenticatedFetch } from '../../api/authApi';
import { useI18n } from '../../i18n/LanguageProvider';
import { triggerBlobDownload } from '../../utils/format';

interface ContainerLogsPanelProps {
  containerId: string;
  containerName: string;
  sanitizeDetail: (detail: string) => string;
  onContainerNotFound: () => void;
}

export default function ContainerLogsPanel({
  containerId,
  containerName,
  sanitizeDetail,
  onContainerNotFound,
}: ContainerLogsPanelProps) {
  const { dict } = useI18n();
  const [logs, setLogs] = useState('');
  const [logsError, setLogsError] = useState('');
  const [follow, setFollow] = useState(true);
  const preRef = useRef<HTMLPreElement | null>(null);
  const onNotFoundRef = useRef(onContainerNotFound);
  const sanitizeRef = useRef(sanitizeDetail);

  useEffect(() => {
    onNotFoundRef.current = onContainerNotFound;
    sanitizeRef.current = sanitizeDetail;
  }, [onContainerNotFound, sanitizeDetail]);

  useEffect(() => {
    setLogs('');
    setLogsError('');
    if (!containerId) return;

    let cancelled = false;
    let recovered = false;

    const logsUrl = new URL(
      `/api/containers/${encodeURIComponent(containerId)}/logs?tail=200`,
      window.location.origin,
    );
    const source = new EventSource(logsUrl, { fetch: authenticatedFetch });

    source.addEventListener('open', () => {
      if (!cancelled) setLogsError('');
    });

    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { logs?: string; error?: string };
        if (cancelled) return;

        if (typeof payload.error === 'string' && payload.error.length > 0) {
          if (!recovered && /not found|404/i.test(payload.error)) {
            recovered = true;
            onNotFoundRef.current();
          } else {
            setLogsError(sanitizeRef.current(payload.error));
          }
          return;
        }

        if (typeof payload.logs === 'string') {
          setLogsError('');
          if (payload.logs.length > 0) {
            const chunk = payload.logs;
            setLogs((prev) => (prev + chunk).slice(-32000));
          }
        }
      } catch {
        // Ignore malformed SSE frames.
      }
    };

    source.addEventListener('error', () => {
      if (!cancelled) {
        setLogsError(dict.containersLogsDisconnected);
      }
    });

    return () => {
      cancelled = true;
      source.close();
    };
  }, [containerId, dict.containersLogsDisconnected]);

  useEffect(() => {
    if (follow && preRef.current) {
      preRef.current.scrollTop = preRef.current.scrollHeight;
    }
  }, [logs, follow]);

  function handleDownload() {
    const blob = new Blob([logs], { type: 'text/plain;charset=utf-8' });
    const safeName = containerName.replace(/[^a-zA-Z0-9._-]/g, '_') || containerId;
    triggerBlobDownload(blob, `${safeName}-logs.txt`);
  }

  return (
    <div className="containers-logs-panel">
      <div className="containers-logs-panel__bar">
        <label className="containers-toggle">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => setFollow(e.target.checked)}
          />
          {dict.containersLogsFollow}
        </label>
        <div className="containers-logs-panel__actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setLogs('')}
            disabled={logs.length === 0}
          >
            {dict.containersLogsClear}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownload}
            disabled={logs.length === 0}
          >
            {dict.containersLogsDownload}
          </button>
        </div>
      </div>

      {logsError ? (
        <p className="containers-logs-error" role="status" data-testid="containers-logs-error">
          {logsError}
        </p>
      ) : null}

      <pre className="containers-terminal" ref={preRef}>
        {logs || dict.containersLogsEmpty}
      </pre>
    </div>
  );
}
