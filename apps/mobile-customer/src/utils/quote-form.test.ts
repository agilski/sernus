import type { BriefFieldDefinition } from '@sernus/contracts';

import { addDays, briefAnswersOf, budgetText, digitsOf, quoteDateRange, quoteDates } from './quote-form';

const JAKARTA = 'Asia/Jakarta';

describe('quoteDateRange: the start dates a request may ask for (as the API checks them)', () => {
  it('the first day must start more than 6 hours from now: at 10:00 tomorrow is fine, at 18:00 or later it’s the day after', () => {
    expect(quoteDateRange(Date.parse('2026-11-14T03:00:00.000Z'), JAKARTA, 0).earliest).toBe('2026-11-15');
    expect(quoteDateRange(Date.parse('2026-11-14T11:00:00.000Z'), JAKARTA, 0).earliest).toBe('2026-11-16');
  });

  it('the service’s days of notice come first when later; up to 180 days ahead', () => {
    const range = quoteDateRange(Date.parse('2026-11-14T03:00:00.000Z'), JAKARTA, 7);
    expect(range).toEqual({ today: '2026-11-14', earliest: '2026-11-21', latest: '2027-05-13' });
  });
});

describe('quoteDates: the request’s days as the detail writes them', () => {
  it('one day, days in a month, across months, across years', () => {
    expect(quoteDates('2026-12-06', 1, 'en')).toBe('Sun 6 Dec 2026');
    expect(quoteDates('2026-12-05', 2, 'en')).toBe('Sat 5 - Sun 6 Dec 2026');
    expect(quoteDates('2026-11-29', 3, 'en')).toBe('Sun 29 Nov - Tue 1 Dec 2026');
    expect(quoteDates('2026-12-31', 2, 'en')).toBe('Thu 31 Dec 2026 - Fri 1 Jan 2027');
  });

  it('addDays counts calendar days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('budgetText and digitsOf', () => {
  const words = { from: (a: string) => `From ${a}`, upTo: (a: string) => `Up to ${a}` };
  const rp = (text: string) => text.replace(/Rp /g, 'Rp\u00a0');

  it('a range, only a floor or only a ceiling', () => {
    expect(budgetText({ min: 40_000_000, max: 60_000_000 }, words)).toBe(rp('Rp 40.000.000 - 60.000.000'));
    expect(budgetText({ min: 40_000_000, max: null }, words)).toBe(rp('From Rp 40.000.000'));
    expect(budgetText({ min: null, max: 60_000_000 }, words)).toBe(rp('Up to Rp 60.000.000'));
  });

  it('keeps only the digits the customer typed, as whole Rupiah', () => {
    expect(digitsOf('Rp 40.000.000')).toBe(40_000_000);
    expect(digitsOf('')).toBeNull();
    expect(digitsOf('abc')).toBeNull();
  });
});

describe('briefAnswersOf: the typed answers as the API takes them', () => {
  const fields: BriefFieldDefinition[] = [
    { key: 'units', type: 'number', label: { en: 'AC units' }, required: true, min: 1 },
    { key: 'floor', type: 'text', label: { en: 'Floor' }, required: false },
  ];

  it('numbers for number questions, trimmed text, blanks left out', () => {
    expect(briefAnswersOf(fields, { units: '12', floor: '  3rd ' })).toEqual({ units: 12, floor: '3rd' });
    expect(briefAnswersOf(fields, { units: '', floor: ' ' })).toEqual({});
  });
});
