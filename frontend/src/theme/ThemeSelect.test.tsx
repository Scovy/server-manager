/**
 * Theme feature regressions:
 * - ThemeSelect contract: default export, {label, system, light, dark} props,
 *   a fieldset/legend radio group with client-provided (translatable) labels
 * - selecting Dark/Light stores the preference and pins the resolved scheme
 *   on <html data-theme>; System stores nothing and follows the OS
 * - a blocked localStorage never breaks rendering or applying the choice
 * - the storage event re-syncs a tab with another tab's change
 * - an OS scheme flip re-resolves only while the preference is System
 * - the pre-paint bootstrap (public/theme-init.js) resolves the same ways
 *
 * jsdom has no window.matchMedia, so every test installs a mock that reads
 * the file-scoped `systemDark` flag. Each case re-imports the theme module
 * (vi.resetModules) because the preference store is a module singleton that
 * reads storage once at import time.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'homelab-theme';

let systemDark = false;
let schemeHandlers: Array<(event: { matches: boolean }) => void> = [];

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;

  systemDark = false;
  schemeHandlers = [];
  window.matchMedia = ((query: string) => ({
    matches: query.includes('dark') ? systemDark : false,
    media: query,
    onchange: null,
    addEventListener: (_type: string, handler: (event: { matches: boolean }) => void) => {
      schemeHandlers.push(handler);
    },
    removeEventListener: () => {},
    addListener: (handler: (event: { matches: boolean }) => void) => {
      schemeHandlers.push(handler);
    },
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

function fireOsSchemeChange() {
  for (const handler of schemeHandlers) handler({ matches: systemDark });
}

/** Plain pre-bundle script from public/ — no types on purpose (CSP-safe). */
async function loadBootstrap(): Promise<void> {
  // @ts-expect-error — untyped by design; it runs before the bundle for FOUC prevention
  await import('../../public/theme-init.js');
}

async function renderThemeSelect() {
  const { default: ThemeSelect } = await import('./ThemeSelect');
  return render(
    <ThemeSelect label="Motyw" system="System" light="Jasny" dark="Ciemny" />,
  );
}

describe('ThemeSelect', () => {
  it('renders a legend-named radio group; System is checked by default', async () => {
    await renderThemeSelect();

    expect(screen.getByText('Motyw')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Jasny' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Ciemny' })).not.toBeChecked();
  });

  it('stores Dark and pins the resolved scheme on <html>', async () => {
    await renderThemeSelect();

    fireEvent.click(screen.getByRole('radio', { name: 'Ciemny' }));

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('radio', { name: 'Jasny' }));

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('System stores nothing and follows the OS scheme as it changes', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'dark');
    await renderThemeSelect();

    fireEvent.click(screen.getByRole('radio', { name: 'System' }));

    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();

    // OS flips to dark while following "system": re-resolve and re-render.
    systemDark = true;
    fireOsSchemeChange();

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('keeps working when localStorage access throws (blocked storage)', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const setItem = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => { throw new Error('blocked'); });

    const { default: ThemeSelect } = await import('./ThemeSelect');
    render(<ThemeSelect label="Motyw" system="System" light="Jasny" dark="Ciemny" />);

    fireEvent.click(screen.getByRole('radio', { name: 'Ciemny' }));

    expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    vi.restoreAllMocks();
  });

  it('syncs with another tab through the storage event', async () => {
    await renderThemeSelect();

    fireEvent(
      window,
      new StorageEvent('storage', { key: STORAGE_KEY, newValue: 'dark' }),
    );

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('radio', { name: 'Ciemny' })).toBeChecked();
  });
});

describe('watcher without a mounted ThemeSelect', () => {
  // main.tsx starts the watcher at bootstrap; routes without a theme
  // consumer (login, dashboard) must still track other tabs and the OS.
  it('follows other tabs, a full storage clear, and OS flips', async () => {
    const { startThemeWatcher } = await import('./theme');
    startThemeWatcher();

    fireEvent(
      window,
      new StorageEvent('storage', {
        key: STORAGE_KEY,
        newValue: 'dark',
        storageArea: window.localStorage,
      }),
    );
    expect(document.documentElement.dataset.theme).toBe('dark');

    // A localStorage.clear() in another tab (key = null) returns to system.
    fireEvent(
      window,
      new StorageEvent('storage', { key: null, newValue: null, storageArea: window.localStorage }),
    );
    expect(document.documentElement.dataset.theme).toBe('light');

    // While following system, an OS flip re-resolves the document.
    systemDark = true;
    fireOsSchemeChange();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('ignores storage events from other areas (sessionStorage)', async () => {
    const { startThemeWatcher } = await import('./theme');
    startThemeWatcher();

    fireEvent(
      window,
      new StorageEvent('storage', {
        key: STORAGE_KEY,
        newValue: 'dark',
        storageArea: window.sessionStorage,
      }),
    );

    // The watcher's own apply() pinned 'light'; a sessionStorage event with
    // our key must not flip it to 'dark'.
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe('useResolvedTheme', () => {
  async function renderProbe() {
    const { startThemeWatcher, useResolvedTheme } = await import('./theme');
    // Production shape: main.tsx starts the watcher before any consumer
    // mounts, and the pre-paint script already pinned the document.
    startThemeWatcher();
    function Probe() {
      return <p data-testid="resolved-theme">{useResolvedTheme()}</p>;
    }
    render(<Probe />);
  }

  it("re-renders consumers when the OS flips while the preference is 'system'", async () => {
    await renderProbe();
    expect(screen.getByTestId('resolved-theme')).toHaveTextContent('light');

    await act(async () => {
      systemDark = true;
      fireOsSchemeChange();
    });

    expect(screen.getByTestId('resolved-theme')).toHaveTextContent('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it("holds a pinned 'light' through an OS flip", async () => {
    window.localStorage.setItem(STORAGE_KEY, 'light');
    await renderProbe();
    expect(screen.getByTestId('resolved-theme')).toHaveTextContent('light');

    await act(async () => {
      systemDark = true;
      fireOsSchemeChange();
    });

    expect(screen.getByTestId('resolved-theme')).toHaveTextContent('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });
});

describe('theme bootstrap (public/theme-init.js)', () => {
  it('resolves the stored preference, then the OS scheme, before paint', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'dark');
    await loadBootstrap();
    expect(document.documentElement.dataset.theme).toBe('dark');

    delete document.documentElement.dataset.theme;
    window.localStorage.clear();
    vi.resetModules();
    await loadBootstrap();
    expect(document.documentElement.dataset.theme).toBe('light');

    systemDark = true;
    delete document.documentElement.dataset.theme;
    vi.resetModules();
    await loadBootstrap();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
