import { messages } from '@sernus/i18n';

import { deviceLocale, i18n } from './i18n';

const phone = (...tags: string[]) => () => tags.map((languageTag) => ({ languageTag }));

describe('i18n', () => {
  it('starts in English, with the provider copy and the shared copy', () => {
    expect(i18n.language).toBe('en');
    expect(i18n.t('tabs.jobs')).toBe(messages.en.provider.tabs.jobs);
    expect(i18n.t('common:providerAppName')).toBe(messages.en.common.providerAppName);
  });

  it('follows the phone’s first supported language, else English (Bahasa isn’t shipped yet)', () => {
    expect(deviceLocale(phone('en-GB'))).toBe('en');
    expect(deviceLocale(phone('id-ID', 'fr-FR'))).toBe('en');
    expect(deviceLocale(phone())).toBe('en');
  });

  it('loads only this app’s namespaces, not the customer or admin copy', () => {
    expect(i18n.hasResourceBundle('en', 'provider')).toBe(true);
    expect(i18n.hasResourceBundle('en', 'common')).toBe(true);
    expect(i18n.hasResourceBundle('en', 'customer')).toBe(false);
    expect(i18n.hasResourceBundle('en', 'admin')).toBe(false);
  });

  it('fills ICU arguments', () => {
    expect(i18n.t('jobDetail.title', { id: 'abc' })).toBe('Job abc');
  });
});
