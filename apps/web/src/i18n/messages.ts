import { messages, type Locale, type Messages } from '@sernus/i18n';

/** What one app's browser code gets: `common` plus its own namespace, not the other apps' copy. */
export const messagesFor = (locale: Locale, app: 'customer' | 'provider' | 'admin'): Pick<Messages, 'common' | typeof app> => {
  const all = messages[locale];
  return { common: all.common, [app]: all[app] } as Pick<Messages, 'common' | typeof app>;
};
