import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// English is the single supported interface language.
import en from '../locales/en.json';

const resources = { en: { translation: en } };

// Only initialize on client side to prevent SSR issues
if (typeof window !== 'undefined') {
  i18n
    .use(initReactI18next)
    .init({
      resources,
      lng: 'en',
      fallbackLng: 'en',
      debug: false,
      interpolation: {
        escapeValue: false,
      },
      react: {
        useSuspense: false,
      },
      initImmediately: false,
    });
}

export default i18n;
