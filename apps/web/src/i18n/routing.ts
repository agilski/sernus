import { defaultLocale, locales } from '@sernus/i18n';
import { defineRouting } from 'next-intl/routing';

/**
 * Customer pages live under `/[locale]` (`/en/...`, later `/id/...`) so search engines index each
 * language; `/` goes to the visitor's language. `/provider` and `/admin` have no locale segment.
 */
export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'always',
});
