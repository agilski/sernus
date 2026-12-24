import { messages } from '@sernus/i18n';

import { deviceLocale, i18n } from './i18n';

const phone = (...tags: string[]) => () => tags.map((languageTag) => ({ languageTag }));

describe('i18n', () => {
  it('starts in English, with the customer copy and the shared copy', () => {
    expect(i18n.language).toBe('en');
    expect(i18n.t('tabs.home')).toBe(messages.en.customer.tabs.home);
    expect(i18n.t('common:auth.signInBody')).toBe(messages.en.common.auth.signInBody);
  });

  it('follows the phone’s first supported language, else English (Bahasa isn’t shipped yet)', () => {
    expect(deviceLocale(phone('en-GB'))).toBe('en');
    expect(deviceLocale(phone('id-ID', 'fr-FR'))).toBe('en');
    expect(deviceLocale(phone())).toBe('en');
  });

  it('loads only this app’s namespaces, not the provider or admin copy', () => {
    expect(i18n.hasResourceBundle('en', 'customer')).toBe(true);
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true);
    expect(i18n.hasResourceBundle('en', 'provider')).toBe(false);
    expect(i18n.hasResourceBundle('en', 'admin')).toBe(false);
  });

  it('reads messages as ICU, the same syntax as the web', () => {
    i18n.addResource('en', 'customer', 'test.greeting', 'Hi {name}, {count, plural, one {# booking} other {# bookings}}');
    expect(i18n.t('test.greeting' as never, { name: 'Ana', count: 2 })).toBe('Hi Ana, 2 bookings');
    expect(i18n.t('test.greeting' as never, { name: 'Ana', count: 1 })).toBe('Hi Ana, 1 booking');
  });
});
