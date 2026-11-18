/**
 * Sernus design tokens, shared by apps/web (Tailwind theme) and apps/mobile (StyleSheet).
 * Brand direction: clean and trustworthy, fresh greens and teals, Figtree.
 * Teal family matches the Figma variables (brand teal #0E7C7B). Leaf green and neutrals
 * are still placeholders: sync them with the Figma variables before building screens.
 */
export const colors = {
  brand: {
    teal: '#0E7C7B',
    tealDark: '#0A5F5E',
    tealLight: '#E6F3F2',
    leaf: '#7BC74D',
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
} as const;

export const fontFamily = {
  sans: 'Figtree',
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

/** Format integer Rupiah for display, e.g. 150000 -> "Rp150.000". */
export const formatRupiah = (amount: number): string =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })
    .format(amount)
    .replace(/\s/g, '');
