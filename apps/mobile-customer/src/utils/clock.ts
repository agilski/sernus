import { formatTime, isLocale } from '@sernus/i18n';
import { getCalendars } from 'expo-localization';

import { i18n } from './i18n';

/** The phone's time zone (Indonesia has three); Jakarta if the phone doesn't say. */
export const deviceTimeZone = (): string => getCalendars()[0]?.timeZone ?? 'Asia/Jakarta';

/** A UTC time as the phone's local clock time in the app's language (`10:15`). */
export const localTime = (iso: string): string => formatTime(iso, isLocale(i18n.language) ? i18n.language : 'en', deviceTimeZone());
