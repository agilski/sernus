import { en } from './messages/en/index.js';

/**
 * Locales the apps ship. English only at launch; adding Bahasa Indonesia means adding `'id'` here
 * and a `messages/id/` tree typed `Messages` (the compiler then demands every key), no app code.
 */
export const locales = ['en'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

/** Every leaf of a message tree as a string: what a translation must provide. */
type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };

/** The message tree, keyed by namespace (`common`, `customer`, `provider`, `admin`). */
export type Messages = Strings<typeof en>;
export type Namespace = keyof Messages;

export const messages: Record<Locale, Messages> = { en };

export const isLocale = (value: unknown): value is Locale => typeof value === 'string' && (locales as readonly string[]).includes(value);

/**
 * The first supported locale in a list of language tags (the phone's languages from
 * expo-localization, a browser's Accept-Language), matched by language (`id-ID` → `id`); else English.
 */
export const pickLocale = <L extends string = Locale>(
  tags: readonly (string | null | undefined)[],
  supported: readonly L[] = locales as unknown as readonly L[],
  fallback: L = defaultLocale as L,
): L => {
  for (const tag of tags) {
    const language = tag?.split(/[-_]/)[0]?.toLowerCase();
    const match = supported.find((l) => l === language);
    if (match) return match;
  }
  return fallback;
};

export { formatDate, formatDateTime, formatMonth, formatTime, formatTimeRange, intlLocale } from './format.js';
