import { useEffect, useRef } from 'react';
import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import { openAdminSocket } from '../api/authApi';

interface ExecTerminalProps {
  containerId: string;
}

export default function ExecTerminal({ containerId }: ExecTerminalProps) {
  const terminalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!terminalRef.current || !containerId) return;

    const term = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 13,
      theme: {
        background: '#12343d',
        foreground: '#eaf0f2',
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);

    const controller = new AbortController();
    let ws: WebSocket | undefined;

    // Guard every refit: xterm's fit reads viewport dimensions and throws on
    // a host with no measurable layout or a terminal mid-teardown.
    const refit = () => {
      if (controller.signal.aborted || !term.element?.isConnected) return;
      try {
        fit.fit();
      } catch {
        // Host not measurable yet; the next resize event refits.
      }
    };

    // xterm's Viewport schedules un-cancellable callbacks (rAF + setTimeout)
    // the moment it opens; if this effect's teardown lands before they fire —
    // React StrictMode's synchronous double-mount, a fast selection switch —
    // they hit a disposed renderer and throw "reading 'dimensions'". Opening
    // in the next frame means a same-frame teardown cancels before the
    // Viewport ever exists; pre-open dispose is safe.
    const host = terminalRef.current;
    const openFrame = window.requestAnimationFrame(() => {
      if (controller.signal.aborted || !host.isConnected) return;
      term.open(host);
      refit();
    });

    const path = `/api/containers/${encodeURIComponent(containerId)}/exec`;
    void openAdminSocket(path, controller.signal).then((socket) => {
      if (controller.signal.aborted) {
        socket.close();
        return;
      }
      ws = socket;
      socket.onopen = () => term.writeln('Connected to container exec session.');
      socket.onmessage = (event) => term.write(String(event.data));
      socket.onerror = () => term.writeln('\r\n[terminal error]');
      socket.onclose = () => term.writeln('\r\n[session closed]');
    }).catch(() => {
      if (!controller.signal.aborted) term.writeln('Could not open an authenticated terminal.');
    });

    const disposable = term.onData((data: string) => {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    });

    const onResize = () => refit();
    window.addEventListener('resize', onResize);

    return () => {
      window.cancelAnimationFrame(openFrame);
      window.removeEventListener('resize', onResize);
      controller.abort();
      disposable.dispose();
      if (ws) {
        ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null;
        ws.close();
      }
      try {
        term.dispose();
      } catch {
        // Teardown can race xterm's last viewport refresh (StrictMode
        // double-mount); never let it surface as a page error.
      }
    };
  }, [containerId]);

  return <div className="exec-terminal" ref={terminalRef} />;
}
