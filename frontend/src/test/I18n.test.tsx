/**
 * i18n regressions (EN/PL, shared navigation, Dashboard, Settings):
 * - default stays English with today's texts, even without a provider
 * - the rail's named native select switches languages live (no reload):
 *   nav + dashboard re-render in Polish, <html lang> and localStorage follow
 * - a persisted choice survives remounts; unknown stored values fall back
 *   to English
 * - Polish stays honest: proper plurals, last-known stamps, Intl comma
 *   decimals, and Docker status words mapped for display (raw fallback)
 * - the alert form works end-to-end in Polish (labels, success, failure)
 * - Settings is localized and hands Polish labels to ThemeSelect
 * - out-of-scope views stay English and are marked lang="en" under a
 *   Polish page (app routes + public/boot EnUntilTranslated)
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { en, pl } from '../i18n/dictionary';
import { LanguageProvider, EnUntilTranslated } from '../i18n/LanguageProvider';
import type { ContainerStat, MetricsSnapshot } from '../types/metrics';

const wsState = {
  current: null as MetricsSnapshot | null,
  currentTs: null as number | null,
  history: [] as import('../metrics/metricsSeries').ChartPoint[],
  status: 'connecting' as 'connecting' | 'connected' | 'reconnecting' | 'error',
};

vi.mock('../hooks/useMetricsWS', () => ({
  useMetricsWS: () => wsState,
}));

vi.mock('../api/metricsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/metricsApi')>()),
  fetchMetricsHistory: vi.fn(),
  fetchAlertConfig: vi.fn(),
  updateAlertConfig: vi.fn(),
}));

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'ada' },
    signOut: vi.fn().mockResolvedValue(undefined),
  }),
}));

vi.mock('../theme/ThemeSelect', () => ({
  // Settings owns the props; this records exactly what it hands over.
  default: ({ label, system, light, dark }: Record<string, string>) => (
    <div data-testid="theme-select">{[label, system, light, dark].join('|')}</div>
  ),
}));

import { fetchAlertConfig, fetchMetricsHistory, updateAlertConfig } from '../api/metricsApi';
import Dashboard from '../pages/Dashboard';
import Settings from '../pages/Settings';
import MainLayout from '../layouts/MainLayout';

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

function OutOfScopePage() {
  return <p>Out-of-scope page stays English</p>;
}

/** Full app shell behind the language provider, on the requested route. */
function renderShell(initial = '/dashboard') {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/containers" element={<OutOfScopePage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

/** Mutate the mocked WS state and re-render the mounted shell. */
function driveWs(view: ReturnType<typeof renderShell>, next: {
  current?: MetricsSnapshot | null;
  currentTs?: number | null;
  status?: typeof wsState.status;
}) {
  Object.assign(wsState, next);
  view.rerender(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/containers" element={<OutOfScopePage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  // History is irrelevant here and a resolving promise would update the
  // Dashboard after the synchronous body ends (act noise); keep it pending.
  vi.mocked(fetchMetricsHistory).mockReset().mockImplementation(() => new Promise(() => {}));
  vi.mocked(fetchAlertConfig).mockReset();
  vi.mocked(updateAlertConfig).mockReset();
  window.localStorage.clear();
  document.documentElement.lang = 'en';
  wsState.current = null;
  wsState.currentTs = null;
  wsState.history = [];
  wsState.status = 'connecting';
});

describe('dictionary integrity', () => {
  it('keeps Polish aligned with every English key, non-empty, status words included', () => {
    expect(Object.keys(pl).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(pl.statusWord).sort()).toEqual(Object.keys(en.statusWord).sort());
    for (const [key, value] of Object.entries(en)) {
      if (typeof value === 'string') {
        expect(value.length).toBeGreaterThan(0);
        expect(typeof (pl as Record<string, unknown>)[key]).not.toBe('undefined');
      }
    }
  });
});

describe('default language', () => {
  it('renders today’s English texts without a provider (existing tests keep passing)', () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    expect(screen.getByText('System Overview')).toBeInTheDocument();
    expect(screen.getByText('No data yet')).toBeInTheDocument();
  });

  it('names the language select with the current UI language and offers autonyms', () => {
    renderShell();
    expect(screen.getByLabelText('Language')).toHaveValue('en');
    expect(screen.getByRole('option', { name: 'English' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Polski' })).toBeInTheDocument();
    expect(document.querySelector('.content__inner')).not.toHaveAttribute('lang');
  });
});

describe('language switching', () => {
  it('switches to Polish live from the rail select: texts, html lang, storage, no reload', () => {
    const view = renderShell('/dashboard');
    expect(screen.getByText('System Overview')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'pl' } });

    // Same mount, new language — nothing remounts or reloads.
    expect(screen.getByText('Przegląd systemu')).toBeInTheDocument();
    expect(screen.queryByText('System Overview')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pulpit' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Usługi' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Wyloguj się' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('pl');
    expect(window.localStorage.getItem('homelab.lang')).toBe('pl');

    // Live WS data keeps rendering through the switch.
    driveWs(view, { current: makeSnapshot(), currentTs: Date.now(), status: 'connected' });
    expect(screen.getByText('Połączono')).toBeInTheDocument();
  });

  it('persists a Polish choice across mounts and falls back for unknown stored values', () => {
    window.localStorage.setItem('homelab.lang', 'pl');
    renderShell('/dashboard');
    expect(screen.getByText('Przegląd systemu')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('pl');

    cleanup();
    window.localStorage.setItem('homelab.lang', 'de');
    renderShell('/dashboard');
    expect(screen.getByText('System Overview')).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
  });

  it('keeps the language select named when the desktop rail is collapsed', () => {
    window.localStorage.setItem('homelab.lang', 'pl');
    renderShell('/dashboard');

    fireEvent.click(screen.getByRole('button', { name: 'Zwiń panel boczny' }));
    expect(document.querySelector('.layout')).toHaveClass('layout--collapsed');

    // The label moves to the visually-hidden clip pattern (still in the
    // a11y tree), so the control keeps its Polish accessible name.
    expect(screen.getByLabelText('Język')).toHaveValue('pl');
  });
});

describe('Polish dashboard', () => {
  function mountPolish() {
    window.localStorage.setItem('homelab.lang', 'pl');
    return renderShell('/dashboard');
  }

  it('inflects container counts (one/few/many) and stamps stale counts as last-known', () => {
    const view = mountPolish();

    driveWs(view, {
      current: makeSnapshot({
        container_summary: { running: 1, total: 1, unhealthy: 1, restarting: 2 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('1 kontener nie przechodzi kontroli stanu')).toBeInTheDocument();
    expect(screen.getByText('2 kontenery w restarcie')).toBeInTheDocument();

    driveWs(view, {
      current: makeSnapshot({
        container_summary: { running: 5, total: 5, unhealthy: 5, restarting: 0 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('5 kontenerów nie przechodzi kontroli stanu')).toBeInTheDocument();

    driveWs(view, {
      current: makeSnapshot({
        container_summary: { running: 1, total: 1, unhealthy: 1, restarting: 0 },
      }),
      currentTs: Date.now() - 65_000,
    });
    expect(
      screen.getByText('1 kontener nie przechodzi kontroli stanu (wg ostatnich danych)'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nieaktualna')).toBeInTheDocument();
  });

  it('keeps the dispatch honest: waiting, unavailable, none in current data', () => {
    const view = mountPolish();
    expect(screen.getByText('Oczekiwanie na pierwszą próbkę')).toBeInTheDocument();

    driveWs(view, { current: makeSnapshot(), currentTs: Date.now() });
    expect(screen.getByText('Ten backend nie raportuje stanu kontenerów')).toBeInTheDocument();

    driveWs(view, {
      current: makeSnapshot({
        container_summary: { running: 2, total: 2, unhealthy: 0, restarting: 0 },
      }),
      currentTs: Date.now(),
    });
    expect(screen.getByText('Brak w bieżących danych')).toBeInTheDocument();
  });

  it('formats numbers with Polish Intl rules and keeps readouts honest', () => {
    const view = mountPolish();
    driveWs(view, {
      current: makeSnapshot({
        disk_used_gb: 110.5,
        disk_total_gb: 200,
        disk_free_gb: 45.3,
        disk_source: 'overlay',
      }),
      currentTs: Date.now(),
    });

    // comma decimals, no grouping — the ledger look survives
    expect(screen.getByText('8,0 / 16,0 GB')).toBeInTheDocument();
    expect(screen.getByText('System plików backendu (/) · overlay · 45 GB wolne')).toBeInTheDocument();
    expect(screen.getByText('12,5')).toBeInTheDocument(); // metric card value (unit is its own span)
  });

  it('maps Docker status words for display and keeps container names raw', () => {
    const view = mountPolish();
    driveWs(view, {
      current: makeSnapshot({
        container_summary: { running: 1, total: 3, unhealthy: 1, restarting: 2 },
        containers: [
          { id: 'abc123def456', name: 'nginx', status: 'running', cpu_percent: 1, mem_usage_mb: 64, mem_limit_mb: 512 },
          { id: 'def456abc123', name: 'busybox', status: 'exited', cpu_percent: 0, mem_usage_mb: 0, mem_limit_mb: 0 },
          { id: 'fed654cba321', name: 'legacy', status: 'weird-state', cpu_percent: 0, mem_usage_mb: 0, mem_limit_mb: 0 },
        ],
      }),
      currentTs: Date.now(),
    });

    expect(screen.getByText('1 z 3 działa')).toBeInTheDocument();
    expect(screen.getByText('niesprawne: 1')).toBeInTheDocument();
    expect(screen.getByText('w restarcie: 2')).toBeInTheDocument();
    expect(screen.getByText('działa')).toBeInTheDocument();
    expect(screen.getByText('zakończony')).toBeInTheDocument();
    // Unknown statuses and container names stay exactly as the API sends them.
    expect(screen.getByText('weird-state')).toBeInTheDocument();
    expect(screen.getByText('nginx')).toBeInTheDocument();
  });

  it('runs the alert form end-to-end in Polish: labels, save, success', async () => {
    vi.mocked(fetchAlertConfig).mockResolvedValue({
      cpu_threshold: 80,
      ram_threshold: 85,
      disk_threshold: 90,
      webhook_url: '',
    });
    vi.mocked(updateAlertConfig).mockResolvedValue({
      cpu_threshold: 80,
      ram_threshold: 85,
      disk_threshold: 90,
      webhook_url: '',
    });
    mountPolish();

    fireEvent.click(screen.getByRole('button', { name: 'Skonfiguruj' }));
    expect(await screen.findByText('Użycie CPU (%)')).toBeInTheDocument();
    expect(screen.getByText('Użycie RAM (%)')).toBeInTheDocument();
    expect(screen.getByText('Użycie dysku (%)')).toBeInTheDocument();
    expect(screen.getByLabelText(/Adres webhooka/)).toBeInTheDocument();
    expect(screen.getByText('Zapisz konfigurację')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Zapisz konfigurację' }));
    expect(await screen.findByText('Konfiguracja alertów zapisana.')).toBeInTheDocument();
    expect(updateAlertConfig).toHaveBeenCalledTimes(1);
  });

  it('report a failed load in Polish with the raw backend detail, and Retry recovers', async () => {
    vi.mocked(fetchAlertConfig)
      .mockRejectedValueOnce(new Error('backend offline'))
      .mockResolvedValueOnce({
        cpu_threshold: 80,
        ram_threshold: 85,
        disk_threshold: 90,
        webhook_url: '',
      });
    mountPolish();

    fireEvent.click(screen.getByRole('button', { name: 'Skonfiguruj' }));

    // a load failure is stated, not masked by an eternal "Loading"
    expect(await screen.findByText('Nie udało się wczytać bieżącej konfiguracji.')).toBeInTheDocument();
    const detail = screen.getByText('backend offline');
    expect(detail).toHaveAttribute('lang', 'en');
    expect(screen.queryByText('Wczytywanie konfiguracji...')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ponów' }));
    expect(await screen.findByText('Użycie CPU (%)')).toBeInTheDocument();
    expect(screen.queryByText('Nie udało się wczytać bieżącej konfiguracji.')).not.toBeInTheDocument();
  });

  it('pairs the localized save warning with the raw backend detail, or shows it alone for non-Errors', async () => {
    const config = { cpu_threshold: 80, ram_threshold: 85, disk_threshold: 90, webhook_url: '' };
    vi.mocked(fetchAlertConfig).mockResolvedValue(config);
    vi.mocked(updateAlertConfig)
      .mockRejectedValueOnce(new Error('409: threshold out of range'))
      .mockRejectedValueOnce('gateway down' as never);
    mountPolish();

    fireEvent.click(screen.getByRole('button', { name: 'Skonfiguruj' }));
    await screen.findByText('Użycie CPU (%)');

    fireEvent.click(screen.getByRole('button', { name: 'Zapisz konfigurację' }));
    expect(await screen.findByText('Nie udało się zapisać konfiguracji.')).toBeInTheDocument();
    const detail = screen.getByText('409: threshold out of range');
    expect(detail).toHaveAttribute('lang', 'en');

    fireEvent.click(screen.getByRole('button', { name: 'Zapisz konfigurację' }));
    expect(await screen.findByText('Nie udało się zapisać konfiguracji.')).toBeInTheDocument();
    expect(screen.queryByText('409: threshold out of range')).not.toBeInTheDocument();
    expect(screen.queryByText('gateway down')).not.toBeInTheDocument();
  });

  it('re-renders an active message in the new language (no string trapped in state)', async () => {
    const config = { cpu_threshold: 80, ram_threshold: 85, disk_threshold: 90, webhook_url: '' };
    vi.mocked(fetchAlertConfig).mockResolvedValue(config);
    vi.mocked(updateAlertConfig).mockResolvedValue(config);
    renderShell('/dashboard');

    fireEvent.click(screen.getByRole('button', { name: 'Configure' }));
    expect(await screen.findByText('CPU Usage (%)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Configuration' }));
    expect(await screen.findByText('Alert configuration saved successfully.')).toBeInTheDocument();

    // switch language while the success message is still shown
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'pl' } });

    expect(screen.getByText('Konfiguracja alertów zapisana.')).toBeInTheDocument();
    expect(screen.queryByText('Alert configuration saved successfully.')).not.toBeInTheDocument();
  });
});

describe('Settings in Polish', () => {
  it('localizes the index and hands Polish labels to ThemeSelect', () => {
    window.localStorage.setItem('homelab.lang', 'pl');
    renderShell('/settings');

    expect(screen.getByRole('heading', { level: 1, name: 'Ustawienia' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Uwierzytelnianie dwuskładnikowe/ })).toHaveAttribute(
      'href',
      '/security',
    );
    expect(screen.getByRole('link', { name: /Progi alertów i webhooki/ })).toHaveAttribute(
      'href',
      '/dashboard#alerts',
    );
    // The shared ThemeSelect receives the translated control strings.
    expect(screen.getByTestId('theme-select')).toHaveTextContent('Motyw|Systemowy|Jasny|Ciemny');
  });
});

describe('untranslated content under a Polish page', () => {
  it('marks out-of-scope app routes lang="en" and leaves localized routes unmarked', () => {
    window.localStorage.setItem('homelab.lang', 'pl');
    renderShell('/containers');
    expect(document.querySelector('.content__inner')).toHaveAttribute('lang', 'en');
    expect(screen.getByText('Out-of-scope page stays English')).toBeInTheDocument();

    cleanup();
    renderShell('/dashboard');
    expect(document.querySelector('.content__inner')).not.toHaveAttribute('lang');
    expect(screen.getByText('Przegląd systemu')).toBeInTheDocument();
  });

  it('public EN content carries lang=en via EnUntilTranslated', () => {
    window.localStorage.setItem('homelab.lang', 'pl');
    render(
      <LanguageProvider>
        <EnUntilTranslated>
          <p>Public sign-in copy</p>
        </EnUntilTranslated>
      </LanguageProvider>,
    );
    expect(screen.getByText('Public sign-in copy').closest('div')).toHaveAttribute('lang', 'en');

    cleanup();
    window.localStorage.removeItem('homelab.lang');
    render(
      <LanguageProvider>
        <EnUntilTranslated>
          <p>Under English this wrapper adds nothing</p>
        </EnUntilTranslated>
      </LanguageProvider>,
    );
    const wrapper = screen.getByText('Under English this wrapper adds nothing').closest('div');
    expect(wrapper).not.toHaveAttribute('lang');
  });
});
