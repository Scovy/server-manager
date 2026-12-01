/**
 * ThemeSelect — the settings control for the System/Light/Dark preference.
 * Labels arrive as props (Settings translates them via the i18n dict); the
 * radio group uses a fieldset/legend so the group name is announced with
 * the options. Persistence, cross-tab sync, OS-scheme tracking, and the
 * <html data-theme> pin live in ./theme.
 */

import { useThemePreference } from './theme';
import type { ThemePreference } from './theme';
import './ThemeSelect.css';

export interface ThemeSelectProps {
  /** Group name, announced as the legend of the radio group. */
  label: string;
  /** Label of the "follow the OS scheme" option. */
  system: string;
  /** Label of the pinned light option. */
  light: string;
  /** Label of the pinned dark option. */
  dark: string;
}

const OPTION_ORDER: ThemePreference[] = ['system', 'light', 'dark'];

export default function ThemeSelect({ label, system, light, dark }: ThemeSelectProps) {
  const [preference, setPreference] = useThemePreference();
  const labels: Record<ThemePreference, string> = { system, light, dark };

  return (
    <fieldset className="theme-select">
      <legend className="theme-select__legend">{label}</legend>
      <div className="theme-select__options">
        {OPTION_ORDER.map((value) => (
          <label key={value} className="theme-select__option">
            <input
              type="radio"
              name="theme-preference"
              value={value}
              checked={preference === value}
              onChange={() => setPreference(value)}
            />
            <span>{labels[value]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
