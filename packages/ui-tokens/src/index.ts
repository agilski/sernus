/**
 * Sernus design tokens, shared by apps/web (Tailwind theme) and the mobile apps (StyleSheet).
 * Brand (Dec 2026): Very Peri with Eggshell Blue, Figtree. Matches the Figma variables
 * (brand #6667AA, brand-dark #4F5090, brand-light #E4F1F0, eggshell #9CC9C6).
 * Booking status colours follow design.md (Dec 2026). Neutrals and the generic `status`
 * colours are still placeholders: sync them with the Figma variables before building screens.
 */
import type { BookingStatus } from '@sernus/contracts';

export const colors = {
  brand: {
    /** Very Peri: buttons, links, active tabs, selected items. */
    primary: '#6667AA',
    primaryDark: '#4F5090',
    /** Eggshell pale: selected surfaces, chips, category tiles, the app icon tile. */
    primaryLight: '#E4F1F0',
    /** Eggshell Blue: avatars, photo placeholders. */
    eggshell: '#9CC9C6',
    /** Deeper Eggshell: the logo's second shape and "nus" in the wordmark. */
    eggshellDeep: '#5E9E9A',
  },
  neutral: {
    0: '#FFFFFF',
    50: '#F7F9F9',
    100: '#EEF2F2',
    300: '#C9D3D2',
    500: '#7A8B89',
    700: '#3E4C4A',
    900: '#142321',
  },
  status: {
    success: '#1F9D55',
    warning: '#E8A317',
    danger: '#D64545',
    info: '#2F80ED',
  },
  /**
   * Booking status pills and status lines (design.md, Dec 2026): text `fg` on `bg`.
   * Keys match `BookingStatus` in @sernus/contracts. "Payment due" is the display label
   * for `finished`, so it uses the same colours. Kept distinct from the brand colours.
   * Quote statuses: Quote requested and Quote sent amber, Deposit due orange (it sits in
   * Payment due with Finished), Expired grey.
   */
  bookingStatus: {
    quote_requested: { fg: '#7A4B00', bg: '#FFF0D6' },
    quote_sent: { fg: '#7A4B00', bg: '#FFF0D6' },
    deposit_due: { fg: '#A33F00', bg: '#FFE6D1' },
    pending: { fg: '#3B4650', bg: '#E8EBED' },
    booked: { fg: '#0A6083', bg: '#DDF1FA' },
    on_the_way: { fg: '#8E2B9E', bg: '#F7E6FA' },
    on_progress: { fg: '#8E2B9E', bg: '#F7E6FA' },
    finished: { fg: '#A33F00', bg: '#FFE6D1' },
    completed: { fg: '#1E7B45', bg: '#DDF3E4' },
    cancelled: { fg: '#B3261E', bg: '#FBE3E3' },
    expired: { fg: '#3B4650', bg: '#E8EBED' },
  } satisfies Record<BookingStatus, { fg: string; bg: string }>,
  /** Amber for Requested (quotes) and countdown lines such as "Auto-cancels in 6h". */
  countdown: { fg: '#7A4B00', bg: '#FFF0D6' },
  /** Sky, for confirmed and info notes (same as Booked). */
  infoNote: { fg: '#0A6083', bg: '#DDF1FA' },
  /** Orchid, for the Owner tag (same as On the way / On progress). */
  ownerTag: { fg: '#8E2B9E', bg: '#F7E6FA' },
} as const;

export const fontFamily = {
  sans: 'Figtree',
} as const;

/**
 * Figtree font names on mobile, as registered by `@expo-google-fonts/figtree`.
 * React Native picks a weight by font name, so use these instead of fontFamily + fontWeight.
 * Each app loads these three in its root layout.
 */
export const nativeFontFamily = {
  regular: 'Figtree_400Regular',
  semibold: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

/** Type scale in px (size / line height). */
export const typeScale = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 14, lineHeight: 20 },
  bodyLg: { size: 16, lineHeight: 24 },
  title: { size: 18, lineHeight: 26 },
  h3: { size: 20, lineHeight: 28 },
  h2: { size: 24, lineHeight: 32 },
  h1: { size: 30, lineHeight: 38 },
} as const;

export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  full: 9999,
} as const;

/**
 * Integer Rupiah for display: 150000 -> "Rp 150.000" (with a no-break space), the same in every
 * language (owner decided 2026-12-24). Built by hand rather than with Intl so every engine (Hermes
 * on older Android too) writes it the same. Money is whole Rupiah: anything else throws.
 */
export const formatRupiah = (amount: number): string => {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`Rupiah must be a whole number, got ${amount}`);
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${amount < 0 ? '-' : ''}Rp\u00a0${digits}`;
};
