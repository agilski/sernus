import { BookingStatus } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { colors, formatRupiah } from './index.js';

describe('booking status colours', () => {
  it('have a colour pair for every booking status', () => {
    expect(Object.keys(colors.bookingStatus).sort()).toEqual([...BookingStatus.options].sort());
  });
});

describe('formatRupiah', () => {
  it('formats integer Rupiah without decimals or spaces', () => {
    expect(formatRupiah(150000)).toBe('Rp150.000');
  });

  it('formats zero', () => {
    expect(formatRupiah(0)).toBe('Rp0');
  });
});
