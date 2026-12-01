/**
 * Theme — shared System/Jasny/Ciemny preference for the whole panel.
 *
 * The bootstrap script (public/theme-init.js) resolves the stored preference
 * before first paint; this module keeps the same resolution live after mount:
 * it pins the resolved scheme on <html data-theme> (the CSS token overrides
 * in index.css follow it), mirrors the hint into
 * <meta name="color-scheme">, and stays in sync with
 * - the OS scheme (matchMedia change) while the preference is "system",
 * - other tabs (storage event).
 * main.tsx starts the singleton watcher at bootstrap, so routes without a
 * theme consumer (login, dashboard) track OS and cross-tab changes too.
 * Storage can be blocked (private mode, site-data policy): every access is
 * wrapped, and the in-memory choice still applies for the current session.
 */

import { useCallback, useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'homelab-theme';

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function readStoredPreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

function systemPrefersDark(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === 'system' ? (systemPrefersDark() ? 'dark' : 'light') : preference;
}

type Listener = () => void;

let current: ThemePreference = readStoredPreference();
const listeners = new Set<Listener>();

function apply(preference: ThemePreference): void {
  document.documentElement.dataset.theme = resolveTheme(preference);
  // Presentational hint only — the author CSS on :root wins; keeps the
  // pre-paint canvas right when this runs before stylesheets apply.
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', preference === 'system' ? 'light dark' : preference);
}

function emit(): void {
  for (const listener of listeners) listener();
}

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;

  // OS scheme flip: re-resolve only while following the system ("system"
  // never stores, and a pinned light/dark is never auto-unpinned).
  window
    .matchMedia?.('(prefers-color-scheme: dark)')
    ?.addEventListener?.('change', () => {
      if (current === 'system') {
        apply(current);
        emit();
      }
    });

  // Another tab changed the shared preference. A null key = full
  // localStorage.clear() (fall back to system); events from other areas
  // (e.g. sessionStorage) never carry our key.
  window.addEventListener('storage', (event) => {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    current = isThemePreference(event.newValue) ? event.newValue : 'system';
    apply(current);
    emit();
  });
}

function subscribe(listener: Listener): () => void {
  watch();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => current;
const getServerSnapshot = (): ThemePreference => 'system';
const getServerResolvedSnapshot = (): ResolvedTheme => 'light';

/** Current preference + setter; re-renders every mounted consumer on change. */
export function useThemePreference(): [ThemePreference, (next: ThemePreference) => void] {
  const preference = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setPreference = useCallback((next: ThemePreference) => {
    current = next;
    try {
      if (next === 'system') window.localStorage.removeItem(THEME_STORAGE_KEY);
      else window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage blocked: the session keeps the choice in memory.
    }
    apply(next);
    emit();
  }, []);

  return [preference, setPreference];
}

/** Effective scheme for surfaces that need a concrete light/dark (CodeMirror).
 * Snapshot is the RESOLVED theme: while the preference stays "system", an OS
 * flip changes this value and re-renders consumers (the logical preference
 * API above stays stable through the same flip). */
export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(
    subscribe,
    () => resolveTheme(current),
    getServerResolvedSnapshot,
  );
}

/** Install the singleton sync listeners (idempotent). Called once at app
 * bootstrap (main.tsx) so routes without a mounted theme consumer — login,
 * dashboard — still follow OS scheme flips and other tabs' changes. */
export function startThemeWatcher(): void {
  watch();
  apply(current);
}
