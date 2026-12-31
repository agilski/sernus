import { describe, expect, it } from 'vitest';
import { parseSeedInput, seedRefusal } from './seed-input.js';

describe('seedRefusal (where the demo seed may run)', () => {
  it('runs where a fixed verification code is set (development and staging only)', () => {
    expect(seedRefusal({ VERIFICATION_DEV_CODE: '123456', APP_ENV: 'staging' })).toBeNull();
    expect(seedRefusal({ VERIFICATION_DEV_CODE: '123456', NODE_ENV: 'development' })).toBeNull();
  });

  it('refuses without the fixed code, so never where real WhatsApp codes go out', () => {
    expect(seedRefusal({ APP_ENV: 'staging' })).toMatch(/VERIFICATION_DEV_CODE/);
  });

  it('refuses in production even if a code is somehow set', () => {
    expect(seedRefusal({ VERIFICATION_DEV_CODE: '123456', APP_ENV: 'production' })).toMatch(/production/);
    expect(seedRefusal({ VERIFICATION_DEV_CODE: '123456', NODE_ENV: 'production' })).toMatch(/production/);
  });
});

describe('parseSeedInput (the Owner logins piped in on stdin)', () => {
  const owner = { phone: '+6281100000001', password: 'a-random-long-password' };

  it('takes one Owner login per sample provider', () => {
    expect(parseSeedInput(JSON.stringify({ ac: owner, massage: { ...owner, phone: '+6281100000002' } }))).toEqual({
      ac: owner,
      massage: { ...owner, phone: '+6281100000002' },
    });
  });

  it('refuses a missing provider, a bad phone or a short password, without echoing what was sent', () => {
    for (const input of [
      JSON.stringify({ ac: owner }),
      JSON.stringify({ ac: { ...owner, phone: '0811' }, massage: owner }),
      JSON.stringify({ ac: owner, massage: { ...owner, password: 'short' } }),
      'not json',
    ]) {
      const run = () => parseSeedInput(input);
      expect(run).toThrow(/Owner logins/);
      try {
        run();
      } catch (error) {
        expect(String(error)).not.toContain('a-random-long-password');
        expect(String(error)).not.toContain('0811');
      }
    }
  });
});
