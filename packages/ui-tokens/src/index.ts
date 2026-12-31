/**
 * Sernus design tokens, shared by apps/web (Tailwind theme) and the mobile apps (StyleSheet).
 * Brand (Dec 2026): Very Peri with Eggshell Blue, Figtree.
 * Colours are the Figma colour variables only (owner decided 2026-12-25), by name:
 * `figma/sernus-colour-variables.json` holds the design chat's export, and figma-variables.test.ts
 * checks every variable and alias against these tokens (`color/ink` → `neutral.ink`,
 * `tone/info/bg` → `tone.info.bg`). Booking status chips are the Figma `status/…` variables.
 * Leaf (#4CC9A0, old hand logo only) is left out on purpose.
 */
import type { BookingStatus } from '@sernus/contracts';

const brand = {
  /** Very Peri: buttons, links, active tabs. */
  primary: '#6667AA',
  /** Pale Eggshell: avatars, tiles, info tone. */
  primaryLight: '#E4F1F0',
  /** Selected rows, pickers and chips. */
  primarySoft: '#EFEFF7',
  /** Icon offset fill (info icons). */
  primaryMid: '#A9AADB',
  /** Eggshell Blue. */
  eggshell: '#9CC9C6',
  /** Logo second shape and "nus" in the wordmark. */
  eggshellDeep: '#5E9E9A',
} as const;

const red = {
  /** Delete, error borders, unread dots. */
  solid: '#D64545',
  /** Red text: Cancelled, Problem, errors. */
  text: '#B3261E',
  /** Problem banners and icon tint. */
  bg: '#FDECEC',
  /** Problem icon fill. */
  mid: '#EF8A8A',
} as const;

/** Completed, Open, Done. */
const green = { text: '#1E7B45', bg: '#DDF3E4', mid: '#7CC489' } as const;
/** Needs action, Closes soon, countdowns; `mid` also for rating stars. */
const amber = {
  text: '#7A4B00',
  bg: '#FFF0D6',
  mid: '#F2B544',
  /** Ongoing-booking and no-address banner outlines. */
  border: '#F2D9A6',
} as const;

const grey = {
  /** Inactive tabs, Closed. */
  icon: '#8A949B',
  /** Placeholders, not-reached steps. */
  placeholder: '#98A2AA',
  /** Radio and checkbox outlines, counters. */
  border: '#B8C0C6',
  /** Disabled buttons and steppers, sheet handle, empty stars. */
  disabled: '#C9D1D6',
  /** Offline bar, queued item text and icons. */
  slate: '#3B4650',
  /** Neutral banners (Reschedule, Cancelled), queued pills. */
  banner: '#E8EBED',
  /** Grey pills (Full this week), quiet buttons. */
  fill: '#F0F2F4',
} as const;

export const colors = {
  brand,
  /** Figma color/white, /bg, /line, /muted, /ink. */
  neutral: {
    /** Cards, sheets, text on Very Peri. */
    white: '#FFFFFF',
    /** Screen background, grey cards and rows. */
    bg: '#F5F7F7',
    /** Borders and dividers. */
    line: '#E3E7EA',
    /** Secondary text. */
    muted: '#5B6770',
    /** Main text and icon lines. */
    ink: '#16212B',
    /** Photo viewer background, dim overlays. */
    scrim: '#0B1A24',
    /** Photo placeholders and controls on the photo viewer. */
    scrimSurface: '#26323B',
  },
  /** Logos on the profile's link chips (Figma social/…): artwork colours, not for UI. */
  social: {
    /** The Instagram gradient's five stops, in order. */
    instagramYellow: '#FEDA75',
    instagramOrange: '#FA7E1E',
    instagramPink: '#D62976',
    instagramPurple: '#962FBF',
    instagramBlue: '#4F5BD5',
    facebook: '#0866FF',
    googleMaps: '#4285F4',
  },
  grey,
  red,
  green,
  amber,
  /** Payment due, Deposit due (text and pills). */
  orange: { text: '#A33F00', bg: '#FFE6D1' },
  /** On the way, On progress, Owner tag (text and pills). */
  orchid: { text: '#8E2B9E', bg: '#F7E6FA', border: '#D5B4DA' },
  /** Booked, info notes. */
  blue: { text: '#0A6083', bg: '#DDF1FA' },
  /**
   * How urgent a notification or banner is (Figma tone/…): background, the icon's offset fill, text.
   * Info: updates that need nothing; action: something to do; problem: went wrong; done: finished.
   */
  tone: {
    info: { bg: brand.primaryLight, fill: brand.primaryMid, text: brand.primary },
    action: { bg: amber.bg, fill: amber.mid, text: amber.text },
    problem: { bg: red.bg, fill: red.mid, text: red.text },
    done: { bg: green.bg, fill: green.mid, text: green.text },
  },
  /** The provider profile's opening line: open, about to change, closed. */
  availability: { open: green.text, closesSoon: amber.text, closed: grey.icon },
  /** Destructive actions such as Delete account. */
  action: { delete: red.solid },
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
  countdown: { fg: amber.text, bg: amber.bg },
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
 * Each app loads these four (the weights Figma uses) in its root layout.
 */
export const nativeFontFamily = {
  regular: 'Figtree_400Regular',
  medium: 'Figtree_500Medium',
  semibold: 'Figtree_600SemiBold',
  bold: 'Figtree_700Bold',
} as const;

export const fontWeight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

/**
 * Type scale in px (size / line height): the sizes the Figma frames use, named by role (owner chose
 * "follow Figma", 2026-12-25). Line heights come from the frames' line spacing.
 */
export const typeScale = {
  /** Tags, tab labels, counters. */
  micro: { size: 11, lineHeight: 14 },
  /** Helper and hint lines under fields, small meta. */
  caption: { size: 12, lineHeight: 16 },
  /** Field labels, banner text, secondary lines. */
  label: { size: 13, lineHeight: 18 },
  body: { size: 14, lineHeight: 20 },
  /** Buttons, list row titles, prices. */
  button: { size: 15, lineHeight: 20 },
  /** Card titles. */
  bodyLg: { size: 16, lineHeight: 22 },
  /** Header titles. */
  title: { size: 17, lineHeight: 22 },
  titleLg: { size: 18, lineHeight: 24 },
  /** Sheet titles. */
  h3: { size: 20, lineHeight: 26 },
  h2: { size: 22, lineHeight: 28 },
  /** Page titles. */
  h1: { size: 26, lineHeight: 32 },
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

/** Corner radius in px, as the Figma frames use them. */
export const radius = {
  sm: 8,
  md: 10,
  /** Inputs, buttons, code boxes, form banners. */
  control: 12,
  /** White cards and status banners. */
  card: 14,
  lg: 16,
  /** Bottom sheets (top corners). */
  sheet: 22,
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
