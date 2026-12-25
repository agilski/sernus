import { maskEmail } from './mask-email';

describe('maskEmail', () => {
  it('keeps the first and last letter of the name and the whole domain', () => {
    expect(maskEmail('tara.anindya@gmail.com')).toBe('t••••••••••a@gmail.com');
  });

  it('hides a two-letter name after its first letter', () => {
    expect(maskEmail('ab@example.com')).toBe('a•@example.com');
  });

  it('hides a one-letter name entirely', () => {
    expect(maskEmail('a@example.com')).toBe('•@example.com');
  });

  it('trims spaces around what was typed', () => {
    expect(maskEmail('  siti@example.com ')).toBe('s••i@example.com');
  });
});
