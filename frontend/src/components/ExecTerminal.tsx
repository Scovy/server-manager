import { useEffect, useRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import { openAdminSocket } from '../api/authApi';

interface ExecTerminalProps {
  containerId: string;
  shell?: '/bin/sh' | '/bin/bash';
  sessionKey?: number;
}

function readTerminalColors(): { background: string; foreground: string } {
  try {
    const styles = getComputedStyle(document.documentElement);
    const background = styles.getPropertyValue('--color-rail').trim() || '#12343d';
    const foreground = styles.getPropertyValue('--color-rail-ink').trim() || '#eaf0f2';
    return { background, foreground };
  } catch {
    return { background: '#12343d', foreground: '#eaf0f2' };
  }
}

export default function ExecTerminal({ containerId, shell, sessionKey = 0 }: ExecTerminalProps) {
  const terminalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!terminalRef.current || !containerId) return;

    const colors = readTerminalColors();
    const term = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: "ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
      fontSize: 13,
      theme: {
        background: colors.background,
        foreground: colors.foreground,
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);

    const controller = new AbortController();
    let ws: WebSocket | undefined;

    const sendResize = () => {
      if (
        ws &&
        ws.readyState === WebSocket.OPEN &&
        typeof ws.send === 'function' &&
        typeof term.cols === 'number' &&
        typeof term.rows === 'number' &&
        term.cols > 0 &&
        term.rows > 0
      ) {
        try {
          ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        } catch {
          // Ignore send errors during teardown.
        }
      }
    };

    // Guard every refit: xterm's fit reads viewport dimensions and throws on
    // a host with no measurable layout or a terminal mid-teardown.
    const refit = () => {
      if (controller.signal.aborted || !term.element?.isConnected) return;
      try {
        fit.fit();
        sendResize();
      } catch {
        // Host not measurable yet; the next resize event refits.
      }
    };

    // xterm's Viewport schedules un-cancellable callbacks (rAF + setTimeout)
    // the moment it opens; deferring open by 1 frame lets StrictMode double-mount
    // cancel cleanly before the Viewport exists.
    const host = terminalRef.current;
    const openFrame = window.requestAnimationFrame(() => {
      if (controller.signal.aborted || !host.isConnected) return;
      term.open(host);
      refit();
    });

    const query = shell ? `?cmd=${encodeURIComponent(shell)}` : '';
    const path = `/api/containers/${encodeURIComponent(containerId)}/exec${query}`;
    void openAdminSocket(path, controller.signal)
      .then((socket) => {
        if (controller.signal.aborted) {
          socket.close();
          return;
        }
        ws = socket;
        socket.onopen = () => {
          term.writeln('Connected to container exec session.');
          sendResize();
        };
        socket.onmessage = (event) => term.write(String(event.data));
        socket.onerror = () => term.writeln('\r\n[terminal error]');
        socket.onclose = () => term.writeln('\r\n[session closed]');
      })
      .catch(() => {
        if (!controller.signal.aborted) term.writeln('Could not open an authenticated terminal.');
      });

    const disposable = term.onData((data: string) => {
      if (ws?.readyState === WebSocket.OPEN && typeof ws.send === 'function') {
        ws.send(data);
      }
    });

    const onResize = () => refit();
    window.addEventListener('resize', onResize);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => refit());
      observer.observe(host);
    }

    return () => {
      window.cancelAnimationFrame(openFrame);
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      controller.abort();
      disposable.dispose();
      if (ws) {
        ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null;
        ws.close();
      }
      try {
        term.dispose();
      } catch {
        // Teardown can race xterm's last viewport refresh; never surface as page error.
      }
    };
  }, [containerId, shell, sessionKey]);

  return <div className="exec-terminal" ref={terminalRef} />;
}
