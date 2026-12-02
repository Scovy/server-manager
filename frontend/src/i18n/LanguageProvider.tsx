/* eslint-disable react-refresh/only-export-components */
/**
 * Language context — EN/PL, no dependencies.
 *
 * - The persistent choice lives in localStorage; default and every
 *   fallback is English, so the panel keeps today's behavior. A
 *   provider-less render (existing component tests) gets the same
 *   English defaults.
 * - `document.documentElement.lang` follows the selection.
 * - `locale` drives Intl number/time formatting: en-GB keeps today's
 *   dot decimals and 24 h clock, pl-PL gives comma decimals and the
 *   same 24 h clock.
 * - `formatNumber` is exact-decimal and grouping-free — the tabular
 *   ledger look of the pre-i18n toFixed readouts survives in both
 *   languages (pl: 12,5 / en: 12.5).
 */

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { dictionaries, en } from './dictionary';
import type { Dictionary, Lang, NumFmt } from './dictionary';

const STORAGE_KEY = 'homelab.lang';

export interface I18n {
  lang: Lang;
  /** Full BCP-47 locale for Intl-based time formatting. */
  locale: 'en-GB' | 'pl-PL';
  dict: Dictionary;
  /** Exact-decimal numeric readout, no digit grouping. */
  formatNumber: NumFmt;
  setLang: (lang: Lang) => void;
}

/** One Intl.NumberFormat per (locale, precision) — chart axes and table
 * cells reuse formatters instead of assuming engine-side caching. */
const numberFormatCache = new Map<string, Intl.NumberFormat>();

function numberFormatter(locale: string): NumFmt {
  return (n, fractionDigits = 0) => {
    const key = `${locale}|${fractionDigits}`;
    let nf = numberFormatCache.get(key);
    if (nf === undefined) {
      nf = new Intl.NumberFormat(locale, {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
        useGrouping: false,
      });
      numberFormatCache.set(key, nf);
    }
    return nf.format(n);
  };
}

const defaultI18n: I18n = {
  lang: 'en',
  locale: 'en-GB',
  dict: en,
  formatNumber: numberFormatter('en-GB'),
  // Persisting without a provider would fight the provider's state; refuse.
  setLang: () => undefined,
};

const I18nContext = createContext<I18n>(defaultI18n);

function readPersistedLang(): Lang {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === 'pl' || stored === 'en' ? stored : 'en';
  } catch {
    return 'en';
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(readPersistedLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      const next = event.newValue;
      setLangState(next === 'pl' || next === 'en' ? next : 'en');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo<I18n>(() => {
    const locale = lang === 'pl' ? 'pl-PL' : 'en-GB';
    return {
      lang,
      locale,
      dict: dictionaries[lang],
      formatNumber: numberFormatter(locale),
      setLang: (next) => {
        try {
          window.localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // Persistence is a preference, never a blocker.
        }
        setLangState(next);
      },
    };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/**
 * Content that is not localized yet: while the page language is Polish
 * it carries `lang="en"`, so assistive tech reads it with English rules.
 */
export function EnUntilTranslated({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  return <div lang={lang === 'pl' ? 'en' : undefined}>{children}</div>;
}
