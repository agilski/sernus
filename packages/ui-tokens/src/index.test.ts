import { BookingStatus } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { colors, formatRupiah, nativeFontFamily, radius, typeScale } from './index.js';

describe('booking status colours', () => {
  it('have a colour pair for every booking status', () => {
    expect(Object.keys(colors.bookingStatus).sort()).toEqual([...BookingStatus.options].sort());
  });
});

describe('neutral colours', () => {
  // The Figma colour variables color/ink, /muted, /line, /bg (owner chose variables only, 2026-12-25).
  it('are the Figma variables, by name', () => {
    expect(colors.neutral).toEqual({ white: '#FFFFFF', bg: '#F5F7F7', line: '#E3E7EA', muted: '#5B6770', ink: '#16212B', scrim: '#0B1A24', scrimSurface: '#26323B' });
  });
});

describe('formatRupiah', () => {
  // "Rp 250.000" in every language (owner decided 2026-12-24); a no-break space keeps Rp with the number.
  it('writes Rp, a space and dot thousands, in every language', () => {
    expect(formatRupiah(150000)).toBe('Rp\u00a0150.000');
    expect(formatRupiah(1500000)).toBe('Rp\u00a01.500.000');
    expect(formatRupiah(1234567890)).toBe('Rp\u00a01.234.567.890');
  });

  it('writes small amounts and zero without separators', () => {
    expect(formatRupiah(0)).toBe('Rp\u00a00');
    expect(formatRupiah(5000)).toBe('Rp\u00a05.000');
    expect(formatRupiah(999)).toBe('Rp\u00a0999');
  });

  it('puts a minus sign before Rp for a negative amount', () => {
    expect(formatRupiah(-25000)).toBe('-Rp\u00a025.000');
  });

  it('refuses a non-integer: money is whole Rupiah', () => {
    expect(() => formatRupiah(1500.5)).toThrow(RangeError);
    expect(() => formatRupiah(Number.NaN)).toThrow(RangeError);
  });
});

describe('type scale', () => {
  // The sizes the Figma frames use, named by role; line heights from the frames' line spacing
  // (owner chose "follow Figma", 2026-12-25).
  it('is the Figma sizes, smallest to largest', () => {
    expect(Object.fromEntries(Object.entries(typeScale).map(([role, { size, lineHeight }]) => [role, [size, lineHeight]]))).toEqual({
      micro: [11, 14],
      caption: [12, 16],
      label: [13, 18],
      body: [14, 20],
      button: [15, 20],
      bodyLg: [16, 22],
      title: [17, 22],
      titleLg: [18, 24],
      h3: [20, 26],
      h2: [22, 28],
      h1: [26, 32],
    });
  });

  it('has a Figtree font on mobile for each Figma weight', () => {
    expect(nativeFontFamily).toEqual({
      regular: 'Figtree_400Regular',
      medium: 'Figtree_500Medium',
      semibold: 'Figtree_600SemiBold',
      bold: 'Figtree_700Bold',
    });
  });
});

describe('corner radius', () => {
  it('is the Figma corners, named by what uses them', () => {
    expect(radius).toEqual({ sm: 8, md: 10, control: 12, card: 14, lg: 16, sheet: 22, full: 9999 });
  });
});
