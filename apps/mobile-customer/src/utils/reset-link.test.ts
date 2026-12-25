import { resetTokenFrom } from './reset-link';

const token = 'A1b2-C3d4_'.repeat(4);

describe('resetTokenFrom', () => {
  it('reads the token after # in the emailed web link', () => {
    expect(resetTokenFrom(`https://sernus.com/reset-password#token=${token}`)).toBe(token);
  });

  it('reads it from the app’s own scheme too', () => {
    expect(resetTokenFrom(`sernus://reset-password#token=${token}`)).toBe(token);
  });

  it('decodes an escaped token', () => {
    expect(resetTokenFrom(`https://sernus.com/reset-password#token=${encodeURIComponent(token)}`)).toBe(token);
  });

  it('ignores a token in the query, which a server could log', () => {
    expect(resetTokenFrom(`https://sernus.com/reset-password?token=${token}`)).toBeNull();
  });

  it('ignores a link to another page', () => {
    expect(resetTokenFrom(`https://sernus.com/confirm-email#token=${token}`)).toBeNull();
  });

  it('ignores a token that is not the right shape', () => {
    expect(resetTokenFrom('https://sernus.com/reset-password#token=short')).toBeNull();
    expect(resetTokenFrom('https://sernus.com/reset-password#token=%E0%A4%A')).toBeNull();
  });

  it('has nothing without a link', () => {
    expect(resetTokenFrom(null)).toBeNull();
  });
});
