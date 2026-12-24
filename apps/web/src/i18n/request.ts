import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { locale as rootLocale } from 'next/root-params';
import { messages } from '@sernus/i18n';
import { routing } from './routing';

/**
 * The locale and messages for each request. Customer pages take the `[locale]` root param;
 * `/provider` and `/admin` have none and use the default until the saved `users.locale` is wired in.
 */
export default getRequestConfig(async ({ locale }) => {
  const requested = locale ?? (await rootLocale());
  const active = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale: active, messages: messages[active] };
});
