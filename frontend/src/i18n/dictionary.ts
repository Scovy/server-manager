/**
 * Typed EN/PL dictionary — user-facing copy of the shared navigation,
 * the Dashboard with its children and the Settings index.
 *
 * `en` is the source of truth: `Dictionary = typeof en` forces every
 * other language to keep exactly the same keys and value shapes (a
 * missing key is a compile error, not a runtime fallback) and the
 * English values are byte-for-byte today's shipped texts, so the
 * default keeps current behavior.
 *
 * Parameterised strings carry `{var}` slots filled by `fill()`. The
 * count phrases that inflect are functions receiving the raw count and
 * the active number formatter (Polish plurals need the number, not the
 * formatted string). Docker status words are mapped for display only —
 * unknown statuses fall back to the raw payload word, and container
 * names / API payloads are never translated.
 */

export const langs = ['en', 'pl'] as const;
export type Lang = (typeof langs)[number];

/** Endonyms for the picker — a language is named by its own speakers. */
export const langNames: Record<Lang, string> = { en: 'English', pl: 'Polski' };

/** Fixed-decimal number formatter (fractionDigits is exact, like toFixed). */
export type NumFmt = (n: number, fractionDigits?: number) => string;

/** Fills `{var}` slots; unknown slots survive verbatim so gaps stay visible. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, key: string) =>
    Object.hasOwn(vars, key) ? String(vars[key]) : slot,
  );
}

/** Polish plural category for a whole-number count. */
function plCount(n: number): 'one' | 'few' | 'many' {
  const cat = new Intl.PluralRules('pl').select(n);
  return cat === 'one' ? 'one' : cat === 'few' ? 'few' : 'many';
}

/** Polish plural noun for a count of containers. */
function plContainers(n: number): string {
  const cat = plCount(n);
  return cat === 'one' ? 'kontener' : cat === 'few' ? 'kontenery' : 'kontenerów';
}

/** Maps a raw Docker status to its UI word; unknown statuses stay raw. */
export function dockerStatusWord(dict: Dictionary, status: string): string {
  const words: Record<string, string> = dict.statusWord;
  return words[status] ?? status;
}

export const en = {
  // ── Shared rail navigation ────────────────────────────────────────────
  navSkip: 'Skip to main content',
  navPrimary: 'Primary',
  navGroupOverview: 'Overview',
  navDashboard: 'Dashboard',
  navGroupServices: 'Services',
  navContainers: 'Containers',
  navMarketplace: 'Marketplace',
  navGroupInfrastructure: 'Infrastructure',
  navStorage: 'Storage',
  navDomains: 'Domains',
  navGroupAdministration: 'Administration',
  navBackup: 'Backup',
  navSecurity: 'Security',
  navSettings: 'Settings',
  navMenu: 'Menu',
  navCloseMenu: 'Close menu',
  navExpand: 'Expand sidebar',
  navCollapse: 'Collapse sidebar',
  navSignedInAs: 'Signed in as',
  navSignOut: 'Sign out',
  navLanguage: 'Language',

  // ── Dashboard page ────────────────────────────────────────────────────
  dashTitle: 'System Overview',
  dashSubtitle: 'Live readings, container status · last hour',
  dashDispatchAria: 'Status dispatch',
  dashReadingsAria: 'Current readings',
  dashConnection: 'Connection',
  dashSampleAge: 'Sample age',
  dashExceptions: 'Exceptions',
  dashConnected: 'Connected',
  dashReconnecting: 'Reconnecting...',
  dashConnecting: 'Connecting...',
  dashUnhealthyCount: (n: number, fmt: NumFmt) =>
    `${fmt(n)} unhealthy container${n === 1 ? '' : 's'}`,
  dashRestartingCount: (n: number, fmt: NumFmt) =>
    `${fmt(n)} restarting container${n === 1 ? '' : 's'}`,
  dashLastKnown: ' (last-known)',
  dashWaiting: 'Waiting for the first sample',
  dashSummaryUnavailableBackend: 'Container status unavailable from this backend',
  dashNoneCurrent: 'None in current data',
  dashNoneLastKnown: 'None in last-known data',
  dashHistoryUnavailable: 'Hour history unavailable',
  dashRetry: 'Retry',
  dashCpuLabel: 'CPU Usage',
  dashMemoryLabel: 'Memory',
  dashDiskLabel: 'Disk Usage',
  dashContainers: 'Containers',
  dashPeak: '1 h peak {v}%',
  dashOfRunning: '{n} of {total} running',
  dashReportingStats: 'reporting stats · summary unavailable',
  dashSummaryUnavailable: 'summary unavailable',
  dashFsName: 'Backend filesystem (/)',
  dashGbFree: '{v} GB free',
  dashGbUsedTotal: '{used} / {total} GB',
  chipUnhealthy: '{n} unhealthy',
  chipRestarting: '{n} restarting',

  // ── Metric card ───────────────────────────────────────────────────────
  cardMeterAria: '{label}: {v} percent used',

  // ── Charts ────────────────────────────────────────────────────────────
  chartCpu: 'CPU Usage History',
  chartMem: 'Memory History',
  chartNet: 'Network Throughput',
  chartRange: 'Last hour · per-minute peak',
  chartTrafficAria: 'Current traffic: {rx}, {tx}',
  chartReceived: 'received',
  chartSent: 'sent',
  chartUnavailable: 'unavailable',
  chartTx: 'TX (sent)',
  chartRx: 'RX (received)',

  // ── Freshness badge ────────────────────────────────────────────────────
  freshNoData: 'No data yet',
  freshFresh: 'Fresh',
  freshStale: 'Stale',
  freshAge: '{age} old',

  // ── Container stats table ─────────────────────────────────────────────
  tableTitle: 'Docker Containers',
  tableManage: 'Manage containers',
  tableEmptyWaiting: 'Waiting for the first metrics sample.',
  tableEmptyWaitingSub: 'Container readings appear once the stream connects.',
  tableEmptyNoReporting: 'No containers are reporting stats.',
  tableEmptyNoReportingSub: '{n} of {total} running at the last sample.',
  tableEmptyHost: 'No containers on this host.',
  tableEmptyHostSub: 'Docker reports no registered containers at the last sample.',
  tableEmptyNoStats: 'No container stats in this sample.',
  tableEmptyNoStatsSub: 'This backend does not report a container summary.',
  tableStatus: 'Status',
  tableName: 'Name',
  tableCpu: 'CPU %',
  tableMemory: 'Memory',
  tableAria: 'Container resource usage',

  /** Docker's own status words, mapped only for display. */
  statusWord: {
    created: 'created',
    running: 'running',
    paused: 'paused',
    restarting: 'restarting',
    removing: 'removing',
    exited: 'exited',
    dead: 'dead',
    unhealthy: 'unhealthy',
  },

  // ── Alert configuration panel ─────────────────────────────────────────
  alertTitle: 'Alert Configuration',
  alertConfigure: 'Configure',
  alertCollapse: 'Collapse',
  alertLoading: 'Loading configuration...',
  alertLoadFailed: 'Could not load the current configuration.',
  alertHelp: 'Trigger a webhook when a metric exceeds its threshold for an extended period.',
  alertCpu: 'CPU Usage (%)',
  alertRam: 'RAM Usage (%)',
  alertDisk: 'Disk Usage (%)',
  alertWebhook: 'Discord / Generic Webhook URL',
  alertSaving: 'Saving...',
  alertSave: 'Save Configuration',
  alertSaved: 'Alert configuration saved successfully.',
  alertSaveFailed: 'Failed to preserve config.',

  // ── Settings index ────────────────────────────────────────────────────
  settingsTitle: 'Settings',
  settingsLead:
    'Settings for this deployment live with the feature they configure. The index below points to the surfaces that exist today.',
  settingsTwoFaTitle: 'Two-factor authentication',
  settingsTwoFaDesc:
    'Enable, verify, and manage the TOTP requirement for your account on the Security page.',
  settingsAlertsTitle: 'Alert thresholds and webhooks',
  settingsAlertsDesc:
    'System alert thresholds and webhook delivery are configured on the dashboard.',
  settingsThemeTitle: 'Theme',
  settingsThemeDesc: 'Choose the panel appearance: system, light, or dark.',
  /** Labels handed to the shared ThemeSelect component. */
  themeLabel: 'Theme',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
};

export type Dictionary = typeof en;

export const pl: Dictionary = {
  // ── Wspólna nawigacja (szyna) ─────────────────────────────────────────
  navSkip: 'Przejdź do treści',
  navPrimary: 'Główna',
  navGroupOverview: 'Przegląd',
  navDashboard: 'Pulpit',
  navGroupServices: 'Usługi',
  navContainers: 'Kontenery',
  navMarketplace: 'Marketplace',
  navGroupInfrastructure: 'Infrastruktura',
  navStorage: 'Magazyn danych',
  navDomains: 'Domeny',
  navGroupAdministration: 'Administracja',
  navBackup: 'Kopie zapasowe',
  navSecurity: 'Bezpieczeństwo',
  navSettings: 'Ustawienia',
  navMenu: 'Menu',
  navCloseMenu: 'Zamknij menu',
  navExpand: 'Rozwiń panel boczny',
  navCollapse: 'Zwiń panel boczny',
  navSignedInAs: 'Zalogowany jako',
  navSignOut: 'Wyloguj się',
  navLanguage: 'Język',

  // ── Pulpit ────────────────────────────────────────────────────────────
  dashTitle: 'Przegląd systemu',
  dashSubtitle: 'Odczyty na żywo, stan kontenerów · ostatnia godzina',
  dashDispatchAria: 'Stan systemu',
  dashReadingsAria: 'Bieżące odczyty',
  dashConnection: 'Połączenie',
  dashSampleAge: 'Wiek próbki',
  dashExceptions: 'Wyjątki',
  dashConnected: 'Połączono',
  dashReconnecting: 'Łączenie ponownie...',
  dashConnecting: 'Łączenie...',
  dashUnhealthyCount: (n, fmt) =>
    `${fmt(n)} ${plContainers(n)} ${plCount(n) === 'few' ? 'nie przechodzą' : 'nie przechodzi'} kontroli stanu`,
  dashRestartingCount: (n, fmt) => `${fmt(n)} ${plContainers(n)} w restarcie`,
  dashLastKnown: ' (wg ostatnich danych)',
  dashWaiting: 'Oczekiwanie na pierwszą próbkę',
  dashSummaryUnavailableBackend: 'Ten backend nie raportuje stanu kontenerów',
  dashNoneCurrent: 'Brak w bieżących danych',
  dashNoneLastKnown: 'Brak w ostatnich danych',
  dashHistoryUnavailable: 'Historia godzinowa niedostępna',
  dashRetry: 'Ponów',
  dashCpuLabel: 'Użycie CPU',
  dashMemoryLabel: 'Pamięć RAM',
  dashDiskLabel: 'Użycie dysku',
  dashContainers: 'Kontenery',
  dashPeak: 'Szczyt z 1 h: {v}%',
  dashOfRunning: '{n} z {total} działa',
  dashReportingStats: 'raportuje statystyki · brak podsumowania',
  dashSummaryUnavailable: 'brak podsumowania',
  dashFsName: 'System plików backendu (/)',
  dashGbFree: '{v} GB wolne',
  dashGbUsedTotal: '{used} / {total} GB',
  chipUnhealthy: 'niesprawne: {n}',
  chipRestarting: 'w restarcie: {n}',

  // ── Karta odczytu ─────────────────────────────────────────────────────
  cardMeterAria: '{label}: wykorzystano {v}%',

  // ── Wykresy ────────────────────────────────────────────────────────────
  chartCpu: 'Historia użycia CPU',
  chartMem: 'Historia pamięci RAM',
  chartNet: 'Przepustowość sieci',
  chartRange: 'Ostatnia godzina · szczyt minutowy',
  chartTrafficAria: 'Bieżący ruch: {rx}, {tx}',
  chartReceived: 'odebrano',
  chartSent: 'wysłano',
  chartUnavailable: 'niedostępne',
  chartTx: 'TX (wysłane)',
  chartRx: 'RX (odebrane)',

  // ── Plakietka świeżości ───────────────────────────────────────────────
  freshNoData: 'Brak danych',
  freshFresh: 'Świeża',
  freshStale: 'Nieaktualna',
  freshAge: '{age} temu',

  // ── Tabela statystyk kontenerów ────────────────────────────────────────
  tableTitle: 'Kontenery Dockera',
  tableManage: 'Zarządzaj kontenerami',
  tableEmptyWaiting: 'Oczekiwanie na pierwszą próbkę metryk.',
  tableEmptyWaitingSub: 'Odczyty kontenerów pojawią się po połączeniu strumienia.',
  tableEmptyNoReporting: 'Żaden kontener nie raportuje statystyk.',
  tableEmptyNoReportingSub: '{n} z {total} działa w ostatniej próbce.',
  tableEmptyHost: 'Brak kontenerów na tym hoście.',
  tableEmptyHostSub: 'Docker zgłasza brak zarejestrowanych kontenerów w ostatniej próbce.',
  tableEmptyNoStats: 'Brak statystyk kontenerów w tej próbce.',
  tableEmptyNoStatsSub: 'Ten backend nie raportuje podsumowania kontenerów.',
  tableStatus: 'Status',
  tableName: 'Nazwa',
  tableCpu: 'CPU %',
  tableMemory: 'Pamięć',
  tableAria: 'Zużycie zasobów kontenerów',

  /** Słowa statusów Dockera, mapowane wyłącznie do wyświetlenia. */
  statusWord: {
    created: 'utworzony',
    running: 'działa',
    paused: 'wstrzymany',
    restarting: 'restartuje',
    removing: 'usuwanie',
    exited: 'zakończony',
    dead: 'martwy',
    unhealthy: 'niesprawny',
  },

  // ── Panel konfiguracji alertów ─────────────────────────────────────────
  alertTitle: 'Konfiguracja alertów',
  alertConfigure: 'Skonfiguruj',
  alertCollapse: 'Zwiń',
  alertLoading: 'Wczytywanie konfiguracji...',
  alertLoadFailed: 'Nie udało się wczytać bieżącej konfiguracji.',
  alertHelp: 'Wyślij webhook, gdy metryka przez dłuższy czas przekracza swój próg.',
  alertCpu: 'Użycie CPU (%)',
  alertRam: 'Użycie RAM (%)',
  alertDisk: 'Użycie dysku (%)',
  alertWebhook: 'Adres webhooka (Discord lub inna usługa)',
  alertSaving: 'Zapisywanie...',
  alertSave: 'Zapisz konfigurację',
  alertSaved: 'Konfiguracja alertów zapisana.',
  alertSaveFailed: 'Nie udało się zapisać konfiguracji.',

  // ── Spis ustawień ─────────────────────────────────────────────────────
  settingsTitle: 'Ustawienia',
  settingsLead: 'Zmień wygląd panelu lub przejdź do ustawień bezpieczeństwa i alertów.',
  settingsTwoFaTitle: 'Uwierzytelnianie dwuskładnikowe',
  settingsTwoFaDesc:
    'Włącz, zweryfikuj i zarządzaj wymogiem TOTP dla swojego konta na stronie Bezpieczeństwo.',
  settingsAlertsTitle: 'Progi alertów i webhooki',
  settingsAlertsDesc: 'Progi alertów systemowych i dostarczanie webhooków konfiguruje się na pulpicie.',
  settingsThemeTitle: 'Motyw',
  settingsThemeDesc: 'Wybierz wygląd panelu: systemowy, jasny lub ciemny.',
  /** Etykiety przekazywane współużytkowanemu komponentowi ThemeSelect. */
  themeLabel: 'Motyw',
  themeSystem: 'Systemowy',
  themeLight: 'Jasny',
  themeDark: 'Ciemny',
};

export const dictionaries: Record<Lang, Dictionary> = { en, pl };
