import { firstName, greetingOf, localDay, localHour } from './home-rules';

describe('greetingOf', () => {
  it('says morning before noon, afternoon until 18:00 and evening after (owner decided 2026-12-26)', () => {
    expect(greetingOf(0)).toBe('morning');
    expect(greetingOf(11)).toBe('morning');
    expect(greetingOf(12)).toBe('afternoon');
    expect(greetingOf(17)).toBe('afternoon');
    expect(greetingOf(18)).toBe('evening');
    expect(greetingOf(23)).toBe('evening');
  });
});

describe('localHour', () => {
  it('reads the hour on the given clock', () => {
    const at = new Date('2026-12-26T04:30:00Z');
    expect(localHour(at, 'Asia/Jakarta')).toBe(11);
    expect(localHour(at, 'Asia/Makassar')).toBe(12);
    expect(localHour(at, 'Asia/Jayapura')).toBe(13);
  });

  it('reads midnight as 0', () => {
    expect(localHour(new Date('2026-12-26T17:00:00Z'), 'Asia/Jakarta')).toBe(0);
  });
});

describe('localDay', () => {
  it('gives the calendar day on the given clock', () => {
    expect(localDay('2026-12-26T18:30:00Z', 'Asia/Jakarta')).toBe('2026-12-27');
    expect(localDay('2026-12-26T16:30:00Z', 'Asia/Jakarta')).toBe('2026-12-26');
  });
});

describe('firstName', () => {
  it('takes the first word of the name', () => {
    expect(firstName('Tara Anindya')).toBe('Tara');
    expect(firstName('  Budi  ')).toBe('Budi');
    expect(firstName('')).toBe('');
  });
});
