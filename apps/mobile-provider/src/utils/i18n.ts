// Hermes, the phones' engine, has no Intl.PluralRules, and ICU plurals need it: without it i18next-icu
// shows the raw message ("{count, plural, …}"). Loaded first, before i18next formats anything.
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-pluralrules/locale-data/id.js';

import { defaultLocale, locales, messages, pickLocale } from '@sernus/i18n';
import { getLocales } from 'expo-localization';
import { createInstance } from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';

/** The namespaces this app ships: the shared copy and the provider copy, not the customer or admin copy. */
export const namespaces = ['common', 'provider'] as const;

/** The phone's first supported language, else English (the saved `users.locale` wins once Profile has a switch). */
export const deviceLocale = (phoneLanguages: () => { languageTag: string }[] = getLocales) => pickLocale(phoneLanguages().map((l) => l.languageTag));

/**
 * i18next set up once at start (imported by the root layout and Jest's setup). Messages come from
 * `@sernus/i18n` in ICU syntax, read through i18next-icu, so they work the same as next-intl on the web.
 */
export const i18n = createInstance();

i18n
  .use(ICU)
  .use(initReactI18next)
  .init({
    resources: Object.fromEntries(locales.map((l) => [l, Object.fromEntries(namespaces.map((ns) => [ns, messages[l][ns]]))])),
    lng: deviceLocale(),
    fallbackLng: defaultLocale,
    supportedLngs: locales,
    ns: namespaces,
    defaultNS: 'provider',
    // Shared copy (`common`) fills in what the app's own namespace doesn't override, e.g. status names.
    fallbackNS: 'common',
    interpolation: { escapeValue: false },
    initAsync: false,
  });
