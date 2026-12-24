import { messages } from '@sernus/i18n';
import { createInstance } from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';

/** As in the apps: their own namespace first, then `common` (`fallbackNS`). */
export const i18n = createInstance();

void i18n
  .use(ICU)
  .use(initReactI18next)
  .init({
    resources: { en: { common: messages.en.common, customer: messages.en.customer, provider: messages.en.provider } },
    lng: 'en',
    ns: ['common', 'customer', 'provider'],
    defaultNS: 'provider',
    fallbackNS: 'common',
    interpolation: { escapeValue: false },
    initAsync: false,
  });
