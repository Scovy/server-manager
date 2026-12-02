/**
 * Typed EN/PL dictionary covering the entire Homelab Dashboard UI.
 *
 * `en` is the source of truth: `Dictionary = typeof en` enforces exact key
 * parity at compile time so no screen can fall out of sync.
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
export function plCount(n: number): 'one' | 'few' | 'many' {
  const cat = new Intl.PluralRules('pl').select(n);
  return cat === 'one' ? 'one' : cat === 'few' ? 'few' : 'many';
}

/** Polish plural noun for a count of containers. */
export function plContainers(n: number): string {
  const cat = plCount(n);
  return cat === 'one' ? 'kontener' : cat === 'few' ? 'kontenery' : 'kontenerów';
}

export function plTemplates(n: number): string {
  const cat = plCount(n);
  return cat === 'one' ? 'szablon' : cat === 'few' ? 'szablony' : 'szablonów';
}

/** Maps a raw Docker status to its UI word; unknown statuses stay raw. */
export function dockerStatusWord(dict: { statusWord: Record<string, string> }, status: string): string {
  const words: Record<string, string> = dict.statusWord;
  return words[status] ?? status;
}
