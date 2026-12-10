import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import es from './locales/es.json';
// Legal copy lives in shared/ so web and mobile render the same document.
// Merged into the `termsPage` namespace here rather than duplicated in the
// locale JSONs — mobile has no i18n runtime and imports the same module.
import { termsEs } from '../../shared/legal/terms.es';
import { privacyEs } from '../../shared/legal/privacy.es';
import { cookiesEs } from '../../shared/legal/cookies.es';
import { disputesEs } from '../../shared/legal/disputes.es';

if (!localStorage.getItem('language')) {
  localStorage.setItem('language', 'es');
}

const initialLng = localStorage.getItem('language') || 'es';

// Only Spanish (the default + fallback) is bundled into the main chunk.
// English is ~176 KB of JSON that ~all users never see, so it is loaded on
// demand the first time the language becomes 'en'. This keeps it out of the
// critical-path bundle that every visitor downloads on first paint.
i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      es: {
        translation: {
          ...es,
          termsPage: termsEs,
          privacy: privacyEs,
          cookies: cookiesEs,
          disputeRes: disputesEs,
        },
      },
    },
    lng: initialLng,
    fallbackLng: 'es',
    partialBundledLanguages: true,
    debug: false,
    interpolation: {
      escapeValue: false,
    },
    detection: {
      order: ['localStorage'],
      lookupLocalStorage: 'language',
      caches: ['localStorage'],
    },
  });

let enLoading: Promise<void> | null = null;
async function ensureEnglishBundle(): Promise<void> {
  if (i18n.hasResourceBundle('en', 'translation')) return;
  if (!enLoading) {
    // English terms ride along with the English bundle so they stay out of the
    // critical-path chunk, same reasoning as en.json itself.
    enLoading = Promise.all([
      import('./locales/en.json'),
      import('../../shared/legal/terms.en'),
      import('../../shared/legal/privacy.en'),
      import('../../shared/legal/cookies.en'),
      import('../../shared/legal/disputes.en'),
    ]).then(([bundle, terms, privacy, cookies, disputes]) => {
      i18n.addResourceBundle('en', 'translation', {
        ...bundle.default,
        termsPage: terms.termsEn,
        privacy: privacy.privacyEn,
        cookies: cookies.cookiesEn,
        disputeRes: disputes.disputesEn,
      }, true, true);
    });
  }
  await enLoading;
}

// Load English when the user switches to it (from any language toggle), then
// re-apply so components re-render with the freshly-loaded strings.
i18n.on('languageChanged', (lng) => {
  // El idioma de la página lo lee el lector de pantalla para elegir la voz (informe UX 2026-12-11): sin esto decía «es» aunque el texto estuviera en inglés.
  if (typeof document !== 'undefined') document.documentElement.lang = lng === 'en' ? 'en' : 'es';
  if (lng === 'en' && !i18n.hasResourceBundle('en', 'translation')) {
    ensureEnglishBundle().then(() => i18n.changeLanguage('en'));
  }
});

// El primer pintado ya sale con el idioma guardado (el evento de arriba solo avisa de los cambios).
if (typeof document !== 'undefined') document.documentElement.lang = initialLng === 'en' ? 'en' : 'es';

// If the persisted language is already English on first load, fetch it now.
if (initialLng === 'en') {
  ensureEnglishBundle().then(() => i18n.changeLanguage('en'));
}

if (import.meta.hot) {
  import.meta.hot.accept('./locales/en.json', (mod) => {
    if (mod) i18n.addResourceBundle('en', 'translation', mod.default, true, true);
  });
  import.meta.hot.accept('./locales/es.json', (mod) => {
    if (mod) i18n.addResourceBundle('es', 'translation', mod.default, true, true);
  });
  import.meta.hot.accept('../../shared/legal/terms.es', (mod) => {
    if (mod) i18n.addResourceBundle('es', 'translation', { termsPage: mod.termsEs }, true, true);
  });
}

export default i18n;
