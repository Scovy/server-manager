/**
 * ExecTerminal mount/unmount regressions:
 * - xterm's viewport refresh throws on hosts without measurable layout
 *   ("Cannot read properties of undefined (reading 'dimensions')" in
 *   Viewport._innerRefresh / syncScrollArea, seen during StrictMode
 *   remounts); a failed fit must never surface as a page error
 * - the authenticated socket banner still wires through the guarded open
 * - teardown runs dispose even when xterm's own dispose flush races
 */

import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const fitMock = vi.fn();
  class FakeTerminal {
    static instances: FakeTerminal[] = [];
    element: HTMLElement | undefined;
    open = vi.fn((host: HTMLElement) => {
      this.element = host;
    });
    loadAddon = vi.fn();
    onData = vi.fn(() => ({ dispose: vi.fn() }));
    write = vi.fn();
    writeln = vi.fn();
    dispose = vi.fn();
    constructor() {
      FakeTerminal.instances.push(this);
    }
  }
  class FakeFitAddon {
    fit = fitMock;
  }
  return { FakeTerminal, FakeFitAddon, fitMock };
});

vi.mock('xterm', () => ({ Terminal: h.FakeTerminal }));
vi.mock('xterm-addon-fit', () => ({ FitAddon: h.FakeFitAddon }));
vi.mock('xterm/css/xterm.css', () => ({}));
vi.mock('../api/authApi', () => ({ openAdminSocket: vi.fn() }));

import { openAdminSocket } from '../api/authApi';
import ExecTerminal from '../components/ExecTerminal';

function makeSocket() {
  return {
    close: vi.fn(),
    onopen: null as (() => void) | null,
    onmessage: null as ((event: unknown) => void) | null,
    onerror: null as (() => void) | null,
    onclose: null as (() => void) | null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.fitMock.mockReset();
  h.FakeTerminal.instances.length = 0;
  vi.mocked(openAdminSocket).mockImplementation(
    () => Promise.resolve(makeSocket() as unknown as WebSocket),
  );
});

describe('ExecTerminal hardening', () => {
  it('opens in the next frame and survives a fit failure (xterm throws on unmeasured hosts)', async () => {
    h.fitMock.mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'dimensions')");
    });

    // The open is deferred one frame: a same-frame teardown (StrictMode
    // double-mount) must cancel it before the terminal ever opens.
    render(<ExecTerminal containerId="abc" />);
    const term = h.FakeTerminal.instances.at(-1);
    expect(term?.open).not.toHaveBeenCalled();

    await waitFor(() => expect(term?.open).toHaveBeenCalledTimes(1));
    expect(h.fitMock).toHaveBeenCalled();
  });

  it('writes the connected banner when the authenticated socket opens', async () => {
    const socket = makeSocket();
    vi.mocked(openAdminSocket).mockResolvedValueOnce(socket as unknown as WebSocket);

    render(<ExecTerminal containerId="abc" />);
    // The component wires socket handlers when the promise resolves.
    await waitFor(() => expect(socket.onopen).not.toBeNull());

    socket.onopen!();

    expect(h.FakeTerminal.instances.at(-1)?.writeln).toHaveBeenCalledWith(
      'Connected to container exec session.',
    );
  });

  it('runs dispose on unmount even when xterm teardown itself throws', () => {
    const view = render(<ExecTerminal containerId="abc" />);
    const term = h.FakeTerminal.instances.at(-1)!;
    term.dispose.mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'dimensions')");
    });

    expect(() => view.unmount()).not.toThrow();
    expect(term.dispose).toHaveBeenCalledTimes(1);
  });

  it('cancels the deferred open entirely when unmounted before the first frame', () => {
    const view = render(<ExecTerminal containerId="abc" />);
    view.unmount();

    // StrictMode's synchronous setup->teardown sequence: no Viewport (and
    // no crash-prone internal callbacks) must ever have been created.
    expect(h.FakeTerminal.instances.at(-1)?.open).not.toHaveBeenCalled();
  });
});
