import { useI18n } from '../i18n/LanguageProvider';
import { langNames, langs, type Lang } from '../i18n/dictionary';
import './LanguageSelect.css';

interface LanguageSelectProps {
  className?: string;
}

export default function LanguageSelect({ className }: LanguageSelectProps) {
  const { lang, dict, setLang } = useI18n();

  return (
    <select
      aria-label={dict.navLanguage}
      value={lang}
      onChange={(e) => setLang(e.target.value as Lang)}
      className={className ? `language-select ${className}` : 'language-select'}
    >
      {langs.map((item) => (
        <option key={item} value={item} className="language-select__option">
          {langNames[item]}
        </option>
      ))}
    </select>
  );
}
