import { formatCountdown, secondsUntil } from './countdown';

describe('secondsUntil', () => {
  it('counts whole seconds left, rounding up, and never below zero', () => {
    const now = Date.parse('2026-12-25T10:00:00.000Z');
    expect(secondsUntil('2026-12-25T10:00:42.000Z', now)).toBe(42);
    expect(secondsUntil('2026-12-25T10:00:41.200Z', now)).toBe(42);
    expect(secondsUntil('2026-12-25T09:59:00.000Z', now)).toBe(0);
  });
});

describe('formatCountdown', () => {
  it('writes minutes and two-digit seconds', () => {
    expect(formatCountdown(42)).toBe('0:42');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(0)).toBe('0:00');
  });
});
