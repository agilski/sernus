import { BookingStatus } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { colors, formatRupiah } from './index.js';

describe('booking status colours', () => {
  it('have a colour pair for every booking status', () => {
    expect(Object.keys(colors.bookingStatus).sort()).toEqual([...BookingStatus.options].sort());
  });
});

describe('neutral colours', () => {
  // The Figma colour variables color/ink, /muted, /line, /bg (owner chose variables only, 2026-12-25).
  it('are the Figma variables, by name', () => {
    expect(colors.neutral).toEqual({ white: '#FFFFFF', bg: '#F5F7F7', line: '#E3E7EA', muted: '#5B6770', ink: '#16212B' });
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
