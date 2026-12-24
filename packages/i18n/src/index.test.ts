import { parse } from '@formatjs/icu-messageformat-parser';
import { describe, expect, it } from 'vitest';
import { defaultLocale, isLocale, locales, messages, pickLocale } from './index.js';
import { en } from './messages/en/index.js';

/** Every leaf of a message tree as [dotted key, text]. */
const leaves = (tree: object, prefix = ''): [string, unknown][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    value !== null && typeof value === 'object' ? leaves(value, `${prefix}${key}.`) : [[`${prefix}${key}`, value] as [string, unknown]],
  );

describe('locales', () => {
  it('ships English only at launch, English by default', () => {
    expect(locales).toEqual(['en']);
    expect(defaultLocale).toBe('en');
    expect(isLocale('en')).toBe(true);
    expect(isLocale('id')).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });

  it('picks the first supported language from a phone or browser list, by language or region tag, else English', () => {
    expect(pickLocale(['en-US'])).toBe('en');
    expect(pickLocale(['id-ID', 'EN-gb'])).toBe('en');
    expect(pickLocale(['id-ID', 'fr'])).toBe('en');
    expect(pickLocale([])).toBe('en');
    expect(pickLocale([null, undefined, ''])).toBe('en');
  });

  it('matches by language once Bahasa ships: a region tag finds it, the first supported one wins', () => {
    const later = ['en', 'id'] as const;
    expect(pickLocale(['id-ID', 'en-US'], later, 'en')).toBe('id');
    expect(pickLocale(['ID_id'], later, 'en')).toBe('id');
    expect(pickLocale(['fr-FR', 'en-GB', 'id'], later, 'en')).toBe('en');
    expect(pickLocale(['fr'], later, 'en')).toBe('en');
  });
});

describe('messages', () => {
  const english = leaves(en);

  it('has the namespaces every app uses', () => {
    expect(Object.keys(en).sort()).toEqual(['admin', 'common', 'customer', 'provider']);
  });

  it('gives every locale exactly the English keys', () => {
    for (const locale of locales) expect(leaves(messages[locale]).map(([k]) => k)).toEqual(english.map(([k]) => k));
  });

  it('has no empty or non-text message', () => {
    for (const locale of locales) {
      for (const [key, text] of leaves(messages[locale])) {
        expect(typeof text, key).toBe('string');
        expect((text as string).trim(), key).not.toBe('');
      }
    }
  });

  it('writes every message in ICU syntax (next-intl, and i18next-icu on mobile)', () => {
    for (const locale of locales) {
      for (const [key, text] of leaves(messages[locale])) expect(() => parse(text as string), key).not.toThrow();
    }
  });

  it('names the same arguments in every locale as in English', () => {
    // Top-level arguments ({name}, {count, plural, …}); literal text nodes carry no name.
    const argsOf = (text: string) => parse(text).flatMap((node) => ('value' in node && node.type !== 0 ? [node.value] : [])).sort();
    const en = new Map(english);
    for (const locale of locales) {
      for (const [key, text] of leaves(messages[locale])) expect(argsOf(text as string), key).toEqual(argsOf(en.get(key) as string));
    }
  });
});
