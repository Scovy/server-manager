/**
 * Dashboard regressions:
 * - REST catch-up: history is re-fetched after every WS reconnect
 * - History load failure is stated in the dispatch with a working Retry
 * - Container card: running/total + unhealthy/restarting chips, and the
 *   '—'/running-only fallbacks when the backend sends no container_summary
 * - Container table: distinguish data absent from zero containers, and
 *   show container statuses as words, not just a colored dot
 * - Freshness badge: Fresh vs Stale from the sample's own time, ticking
 *   even while the stream is down, plus the sample clock as <time>
 * - Dispatch fallbacks stay honest: waiting / summary unavailable /
 *   none current / none last-known, with stale counts marked last-known
 * - '#alerts' fragment arrival scrolls to the alert panel (React Router
 *   ignores fragments on client navigation); plain routes never jump
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const wsState = {
  current: null as import('../types/metrics').MetricsSnapshot | null,
  currentTs: null as number | null,
  history: [] as import('../metrics/metricsSeries').ChartPoint[],
  status: 'connecting' as 'connecting' | 'connected' | 'reconnecting' | 'error',
};

vi.mock('../hooks/useMetricsWS', () => ({
  useMetricsWS: () => wsState,
}));

const fetchHistory = vi.fn();
vi.mock('../api/metricsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/metricsApi')>()),
  fetchMetricsHistory: (...args: Parameters<typeof fetchHistory>) => fetchHistory(...args),
}));

import Dashboard from '../pages/Dashboard';
import Settings from '../pages/Settings';
import type { ContainerStat, MetricsSnapshot } from '../types/metrics';

function makeSnapshot(overrides: Partial<MetricsSnapshot> = {}): MetricsSnapshot {
  return {
    cpu_percent: 12.5,
    ram_percent: 50,
    ram_used_mb: 8192,
    ram_total_mb: 16384,
    disk_percent: 55.2,
    disk_used_gb: 110.5,
    disk_total_gb: 200,
    net_bytes_sent: 1_000,
    net_bytes_recv: 2_000,
    containers: [] as ContainerStat[],
    ...overrides,
  };
}

/** Mutate the mocked WS state and re-render the same Dashboard instance. */
function mountDashboard() {
  const view = render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>,
  );
  return (next: {
    current?: MetricsSnapshot | null;
    currentTs?: number | null;
    status?: typeof wsState.status;
  }) => {
    Object.assign(wsState, next);
    view.rerender(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
  };
}

beforeEach(() => {
  fetchHistory.mockReset();
  fetchHistory.mockResolvedValue([]);
  wsState.current = null;
  wsState.currentTs = null;
  wsState.history = [];
  wsState.status = 'connecting';
});

describe('REST catch-up on reconnect', () => {
  it('cold load once, skips the first connect, refetches after later reconnects', async () => {
    const update = mountDashboard();
    await waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(1)); // cold load

    update({ status: 'connected' }); // first connect: cold load already covers it
    update({ status: 'connected' }); // no transition
    await waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(1));

    update({ status: 'reconnecting' });
    update({ status: 'connected' });
    await waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(2));
    expect(fetchHistory).toHaveBeenCalledWith({ limit: 90 });
  });

  it('ignores a stale in-flight response that resolves after the dashboard settled', async () => {
    fetchHistory.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve([]), 25)),
    );
    mountDashboard();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(screen.getByText('System Overview')).toBeInTheDocument();
  });
});

describe('Container summary card', () => {
  it('shows running/total with unhealthy and restarting chips', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        container_summary: { running: 2, total: 5, unhealthy: 1, restarting: 2 },
      }),
      currentTs: Date.now(),
    });

    expect(screen.getByText('2')).toBeInTheDocument(); // count, not a decimal
    expect(screen.getByText('2 of 5 running')).toBeInTheDocument();
    expect(screen.getByText('1 unhealthy')).toBeInTheDocument();
    expect(screen.getByText('2 restarting')).toBeInTheDocument();
  });

  it('falls back to a stats-count label when summary is missing', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        containers: [
          { id: 'abc123def456', name: 'nginx', status: 'running', cpu_percent: 1, mem_usage_mb: 64, mem_limit_mb: 512 },
        ],
      }),
    });

    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('reporting stats · summary unavailable')).toBeInTheDocument();
  });

  it('shows — (not 0) when no summary and no container stats arrive', () => {
    const update = mountDashboard();
    update({ current: makeSnapshot(), currentTs: Date.now() });
    expect(screen.getByText('summary unavailable')).toBeInTheDocument();
  });
});

describe('Current traffic readout (Network Throughput header)', () => {
  it('shows the newest live pair, never an old DB rate', () => {
    const update = mountDashboard();
    const t = Date.now();
    wsState.history = [
      { ts: t - 2_000, cpu: 1, ram: 1, net_sent: 1_000, net_recv: 2_000 },
      { ts: t - 1_000, cpu: 1, ram: 1, net_sent: 3_048, net_recv: 2_048 },
    ];
    update({ current: makeSnapshot(), currentTs: t - 1_000, status: 'connected' });

    expect(screen.getByText('↑ 2.0 KB/s')).toBeInTheDocument();
    expect(screen.getByText('↓ 48 B/s')).toBeInTheDocument();
  });

  it('renders — when the latest live pair is a counter reset', () => {
    const update = mountDashboard();
    const t = Date.now();
    wsState.history = [
      { ts: t - 2_000, cpu: 1, ram: 1, net_sent: 9_000, net_recv: 9_000 },
      { ts: t - 1_000, cpu: 1, ram: 1, net_sent: 100, net_recv: 200 },
    ];
    update({ current: makeSnapshot(), currentTs: t - 1_000, status: 'connected' });

    expect(screen.getByText('↑ —')).toBeInTheDocument();
    expect(screen.getByText('↓ —')).toBeInTheDocument();
  });

  it('renders — when the stream is stale or disconnected', () => {
    const update = mountDashboard();
    const t = Date.now();
    wsState.history = [
      { ts: t - 65_000, cpu: 1, ram: 1, net_sent: 0, net_recv: 0 },
      { ts: t - 64_000, cpu: 1, ram: 1, net_sent: 64_000, net_recv: 0 },
    ];
    update({ current: makeSnapshot(), currentTs: t - 64_000, status: 'connected' });
    expect(screen.getByText('↑ —')).toBeInTheDocument();

    update({ currentTs: t - 1_000, status: 'reconnecting' }); // fresh ts, dead socket
    expect(screen.getByText('↑ —')).toBeInTheDocument();
  });

  it('renders — before any live samples exist (cold load, REST only)', () => {
    const update = mountDashboard();
    update({ status: 'connected' });
    expect(screen.getByText('↑ —')).toBeInTheDocument();
  });
});

describe('Disk card', () => {
  it('uses the reported free space instead of computing total-used', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        disk_used_gb: 110.5,
        disk_total_gb: 200,
        disk_free_gb: 45.3, // not 89.5 — FS reserve is not free
        disk_source: 'overlay',
      }),
      currentTs: Date.now(),
    });

    expect(screen.getByText('Backend filesystem (/) · overlay · 45 GB free')).toBeInTheDocument();
  });

  it('on older APIs without disk_free_gb shows used/total instead of a made-up free value', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({ disk_used_gb: 110.5, disk_total_gb: 200, disk_free_gb: undefined }),
      currentTs: Date.now(),
    });

    expect(screen.getByText('Backend filesystem (/) · 111 / 200 GB')).toBeInTheDocument();
  });
});

describe('History load failure', () => {
  it('states the failure in the dispatch and clears it after a successful retry', async () => {
    fetchHistory.mockRejectedValueOnce(new Error('history endpoint down'));
    mountDashboard();

    expect(await screen.findByText('Hour history unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(fetchHistory).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText('Hour history unavailable')).not.toBeInTheDocument(),
    );
  });
});

describe('#alerts anchor navigation', () => {
  // jsdom has no layout; the scroll call itself is the contract here.
  // The real-browser scroll measurement lives in the setup-synth e2e.
  function mockScrollIntoView() {
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    return () => {
      Element.prototype.scrollIntoView = original;
    };
  }

  it('scrolls to the alert panel and focuses its heading on hash arrival', () => {
    const restore = mockScrollIntoView();
    try {
      render(
        <MemoryRouter initialEntries={['/dashboard#alerts']}>
          <Dashboard />
        </MemoryRouter>,
      );

      const panel = document.getElementById('alerts');
      expect(panel).not.toBeNull();
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(panel?.querySelector('h3')).toBe(document.activeElement);
    } finally {
      restore();
    }
  });

  it('never scrolls a plain dashboard arrival (no jump on normal routes)', () => {
    const restore = mockScrollIntoView();
    try {
      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Dashboard />
        </MemoryRouter>,
      );

      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('clicking the Settings alert row navigates and scrolls to the panel', () => {
    const restore = mockScrollIntoView();
    try {
      render(
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<Settings />} />
            <Route path="/dashboard" element={<Dashboard />} />
          </Routes>
        </MemoryRouter>,
      );

      fireEvent.click(screen.getByRole('link', { name: /alert thresholds and webhooks/i }));

      expect(screen.getByText('System Overview')).toBeInTheDocument();
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(document.getElementById('alerts')).toBeInstanceOf(HTMLElement);
      expect(document.activeElement?.textContent).toBe('Alert Configuration');
    } finally {
      restore();
    }
  });
});

describe('Status dispatch', () => {
  it('states real exceptions from the container summary', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        container_summary: { running: 2, total: 5, unhealthy: 1, restarting: 2 },
      }),
      currentTs: Date.now(),
    });

    expect(screen.getByText('1 unhealthy container')).toBeInTheDocument();
    expect(screen.getByText('2 restarting containers')).toBeInTheDocument();
  });

  it('identifies reported counts as last-known when the sample is stale', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        container_summary: { running: 2, total: 5, unhealthy: 1, restarting: 2 },
      }),
      currentTs: Date.now() - 65_000,
    });

    expect(screen.getByText('1 unhealthy container (last-known)')).toBeInTheDocument();
    expect(screen.getByText('2 restarting containers (last-known)')).toBeInTheDocument();
  });

  it('falls back honestly per state: waiting, unavailable, none, last-known', () => {
    const update = mountDashboard();

    // Before any sample — waiting, not "no exceptions"
    expect(screen.getByText('Waiting for the first sample')).toBeInTheDocument();

    // Sample present, older backend without a container summary
    update({ current: makeSnapshot(), currentTs: Date.now() });
    expect(screen.getByText('Container status unavailable from this backend')).toBeInTheDocument();

    // Fresh sample, clean summary
    update({
      current: makeSnapshot({
        container_summary: { running: 2, total: 2, unhealthy: 0, restarting: 0 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('None in current data')).toBeInTheDocument();

    // Stale sample, clean summary — last-known, not current
    update({
      current: makeSnapshot({
        container_summary: { running: 2, total: 2, unhealthy: 0, restarting: 0 },
      }),
      currentTs: Date.now() - 65_000,
    });
    expect(screen.getByText('None in last-known data')).toBeInTheDocument();
  });
});

describe('Container table empty states', () => {
  it('distinguishes data absent from zero containers', () => {
    const update = mountDashboard();

    // No sample at all — data is absent, not "no containers"
    expect(screen.getByText('Waiting for the first metrics sample.')).toBeInTheDocument();

    // Docker reachable, zero registered containers
    update({
      current: makeSnapshot({
        container_summary: { running: 0, total: 0, unhealthy: 0, restarting: 0 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('No containers on this host.')).toBeInTheDocument();

    // Containers registered, none reporting stats
    update({
      current: makeSnapshot({
        container_summary: { running: 0, total: 3, unhealthy: 0, restarting: 0 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('No containers are reporting stats.')).toBeInTheDocument();
    expect(screen.getByText('0 of 3 running at the last sample.')).toBeInTheDocument();
  });

  it('shows container statuses as words, not just a colored dot', () => {
    const update = mountDashboard();
    update({
      current: makeSnapshot({
        containers: [
          { id: 'abc123def456', name: 'nginx', status: 'running', cpu_percent: 1, mem_usage_mb: 64, mem_limit_mb: 512 },
          { id: 'def456abc123', name: 'busybox', status: 'exited', cpu_percent: 0, mem_usage_mb: 0, mem_limit_mb: 0 },
        ],
      }),
    });

    expect(screen.getByText('running')).toBeInTheDocument();
    expect(screen.getByText('exited')).toBeInTheDocument();
  });
});

describe('Freshness badge', () => {
  it('reads Fresh from a recent sample and Stale from an old one', () => {
    const update = mountDashboard();
    update({ current: makeSnapshot(), currentTs: Date.now() - 2_000 });
    expect(screen.getByText('Fresh')).toBeInTheDocument();
    expect(screen.getByText(/2 s old/)).toBeInTheDocument();

    update({ currentTs: Date.now() - 65_000 });
    expect(screen.getByText('Stale')).toBeInTheDocument();
    expect(screen.getByText(/65 s old/)).toBeInTheDocument();
  });

  it('renders the sample time as a machine-readable local clock', () => {
    const update = mountDashboard();
    const t = Date.now();
    update({ current: makeSnapshot(), currentTs: t });

    const clock = screen.getByText((_, element) => element?.tagName === 'TIME');
    const d = new Date(t);
    const two = (n: number) => String(n).padStart(2, '0');
    const expected = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    expect(clock).toHaveTextContent(expected);
    expect(clock).toHaveAttribute('datetime', new Date(t).toISOString());
  });

  it('keeps increasing the displayed age while the stream is down', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const update = mountDashboard();
      update({ current: makeSnapshot(), currentTs: Date.now() - 2_000 });
      expect(screen.getByText(/2 s old/)).toBeInTheDocument();

      update({ status: 'reconnecting' }); // stream drops — badge keeps ticking
      await vi.advanceTimersByTimeAsync(3_000);
      expect(screen.getByText(/5 s old/)).toBeInTheDocument();
      expect(screen.getByText('Fresh')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
