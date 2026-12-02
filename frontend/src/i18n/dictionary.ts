/**
 * Typed EN/PL dictionary barrel covering the entire Homelab Dashboard UI.
 *
 * `en` is the source of truth: `Dictionary` enforces exact key parity in `pl`
 * at compile time so no screen can fall out of sync.
 */

import { en, type Dictionary } from './en';
import {
  dockerStatusWord,
  fill,
  langNames,
  langs,
  type Lang,
  type NumFmt,
} from './helpers';
import { pl } from './pl';

export {
  dockerStatusWord,
  en,
  fill,
  langNames,
  langs,
  pl,
  type Dictionary,
  type Lang,
  type NumFmt,
};

export const dictionaries: Record<Lang, Dictionary> = { en, pl };
