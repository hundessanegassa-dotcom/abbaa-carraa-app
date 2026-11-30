import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export default function LanguageToggle() {
  const { i18n } = useTranslation();

  useEffect(() => {
    i18n.changeLanguage('en');
    if (typeof window !== 'undefined') {
      localStorage.setItem('appLanguage', 'en');
      localStorage.setItem('language', 'en');
    }
  }, [i18n]);

  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-600" aria-label="Application language">
      🇬🇧 English
    </span>
  );
}
