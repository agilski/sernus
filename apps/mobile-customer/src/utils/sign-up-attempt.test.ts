import { signUpAttempt } from './sign-up-attempt';

const attempt = {
  verificationToken: 'v'.repeat(40),
  phone: '+6281298765432',
  verification: { channel: 'whatsapp' as const, expiresAt: '2026-12-25T10:10:00.000Z', resendAvailableAt: '2026-12-25T10:01:00.000Z' },
};

afterEach(() => signUpAttempt.clear());

describe('signUpAttempt', () => {
  it('keeps the attempt in memory until cleared', () => {
    expect(signUpAttempt.get()).toBeNull();
    signUpAttempt.set(attempt);
    expect(signUpAttempt.get()).toEqual(attempt);
    signUpAttempt.clear();
    expect(signUpAttempt.get()).toBeNull();
  });

  it('records where a resent code went', () => {
    signUpAttempt.set(attempt);
    const sms = { channel: 'sms' as const, expiresAt: '2026-12-25T10:12:00.000Z', resendAvailableAt: '2026-12-25T10:03:00.000Z' };
    signUpAttempt.resent(sms);
    expect(signUpAttempt.get()?.verification).toEqual(sms);
  });
});
