import type { SignUpRequest } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeAccessTokenSigner,
  FakeClock,
  InMemorySessions,
  FakeVerificationSender,
  InMemoryUserAccounts,
  fakeHasher,
  fixedCodes,
} from '../../../../test/fakes/identity.fakes.js';
import { ResendVerificationCodeUseCase } from './resend-verification-code.use-case.js';
import { SessionIssuer } from './session-issuer.js';
import { SignUpUseCase } from './sign-up.use-case.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';
import { VerifyPhoneUseCase } from './verify-phone.use-case.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const PHONE = '+6281234567890';

const request = (overrides: Partial<SignUpRequest> = {}): SignUpRequest => ({
  name: 'Siti Rahma',
  phone: PHONE,
  email: 'siti@example.com',
  password: 'secret-pass',
  acceptTerms: true,
  locale: 'en',
  ...overrides,
});

const setup = (codes = ['111111', '222222', '333333']) => {
  const repo = new InMemoryUserAccounts();
  const sender = new FakeVerificationSender();
  const clock = new FakeClock(T0);
  const issuer = new VerificationCodeIssuer(repo, sender, fixedCodes(...codes), clock);
  const sessions = new InMemorySessions();
  return {
    repo,
    sessions,
    sender,
    clock,
    signUp: new SignUpUseCase(repo, fakeHasher, issuer, clock),
    verify: new VerifyPhoneUseCase(repo, new SessionIssuer(sessions, new FakeAccessTokenSigner(clock), clock), clock),
    resend: new ResendVerificationCodeUseCase(repo, issuer),
  };
};

/** The stored customer with this phone. */
const stored = (repo: InMemoryUserAccounts, phone = PHONE) =>
  [...repo.users.values()].find((u) => u.kind === 'customer' && u.phone === phone)!;

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RuleViolationError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('expected a rule violation');
};

describe('SignUpUseCase', () => {
  it('creates an unverified customer and sends a code by WhatsApp (CA-03)', async () => {
    const { signUp, repo, sender } = setup();
    const result = await signUp.execute('customer', request());

    expect(stored(repo)).toMatchObject({ kind: 'customer', phone: PHONE, passwordHash: 'hashed:secret-pass', phoneVerifiedAt: null });
    expect(sender.sent).toEqual([{ to: PHONE, code: '111111', channel: 'whatsapp', purpose: 'sign_up', locale: 'en' }]);
    expect(result.verification).toEqual({
      channel: 'whatsapp',
      expiresAt: '2026-12-10T03:10:00.000Z',
      resendAvailableAt: '2026-12-10T03:01:00.000Z',
    });
    expect(repo.outbox).toEqual([]);
  });

  it('returns a secret token for this attempt, keeps only its hash, and does not reveal the account id', async () => {
    const { signUp, repo } = setup();
    const result = await signUp.execute('customer', request());
    expect(result.verificationToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(result).not.toHaveProperty('userId');
    expect(stored(repo).signUpTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored(repo).signUpTokenHash).not.toContain(result.verificationToken);
  });

  it('falls back to SMS when WhatsApp cannot deliver (CA-04)', async () => {
    const { signUp, sender } = setup();
    sender.failing.add('whatsapp');
    const result = await signUp.execute('customer', request());
    expect(result.verification.channel).toBe('sms');
    expect(sender.sent.map((m) => m.channel)).toEqual(['sms']);
  });

  it('saves nothing when no channel can deliver', async () => {
    const { signUp, sender, repo } = setup();
    sender.failing.add('whatsapp').add('sms');
    expect((await rejection(signUp.execute('customer', request()))).code).toBe('VERIFICATION_SEND_FAILED');
    expect(repo.users.size).toBe(0);
  });

  it('refuses a phone that already has an active customer account (CA-08)', async () => {
    const { signUp, repo } = setup();
    repo.add(aUser().withPhone(PHONE).verified().build());
    expect((await rejection(signUp.execute('customer', request()))).code).toBe('PHONE_TAKEN');
  });

  it('signs up a staff account for a business Owner (OB-01), separate from a customer account on the same phone', async () => {
    const { signUp, repo } = setup();
    repo.add(aUser().withPhone(PHONE).verified().build());
    await signUp.execute('staff', request());
    const staff = [...repo.users.values()].find((u) => u.kind === 'staff' && u.phone === PHONE);
    expect(staff).toMatchObject({ kind: 'staff', phoneVerifiedAt: null });
    expect([...repo.users.values()].filter((u) => u.phone === PHONE)).toHaveLength(2);
  });

  it('refuses a phone that already has an active staff account', async () => {
    const { signUp, repo } = setup();
    repo.add(aUser().withKind('staff').withPhone(PHONE).verified().build());
    expect((await rejection(signUp.execute('staff', request()))).code).toBe('PHONE_TAKEN');
  });

  it('allows the same phone for a staff account and a customer account', async () => {
    const { signUp, repo } = setup();
    repo.add(aUser().withKind('staff').withPhone(PHONE).verified().build());
    await expect(signUp.execute('customer', request())).resolves.toBeDefined();
  });

  it('does not refuse an email another account uses: emails are reserved only once confirmed (no email squatting)', async () => {
    const { signUp, repo } = setup();
    repo.add(aUser().withPhone('+6281299990000').withEmail('siti@example.com').verified().build());
    await expect(signUp.execute('customer', request())).resolves.toBeDefined();
  });

  it('signing up again before verifying replaces the details and the token, and keeps the account id', async () => {
    const { signUp, repo, clock } = setup();
    const first = await signUp.execute('customer', request());
    const firstId = stored(repo).id;
    clock.advanceMinutes(2);
    const second = await signUp.execute('customer', request({ name: 'Budi', password: 'another-pass' }));
    expect(second.verificationToken).not.toBe(first.verificationToken);
    expect(repo.users.size).toBe(1);
    expect(stored(repo)).toMatchObject({ id: firstId, name: 'Budi', passwordHash: 'hashed:another-pass' });
  });

  it('signing up again still waits out the 60-second resend gap', async () => {
    const { signUp } = setup();
    await signUp.execute('customer', request());
    expect((await rejection(signUp.execute('customer', request()))).code).toBe('VERIFICATION_RESEND_TOO_SOON');
  });
});

describe('VerifyPhoneUseCase', () => {
  const signedUp = async () => {
    const ctx = setup();
    const { verificationToken: token } = await ctx.signUp.execute('customer', request());
    return { ...ctx, token, userId: stored(ctx.repo).id };
  };

  it('activates the account, logs the device in, and writes UserRegistered and PhoneVerified to the outbox', async () => {
    const { verify, repo, sessions, token, userId, clock } = await signedUp();
    clock.advanceMinutes(3);
    const result = await verify.execute({ verificationToken: token, code: '111111' });
    expect(result).toMatchObject({
      userId,
      phoneVerifiedAt: '2026-12-10T03:03:00.000Z',
      accessTokenExpiresAt: '2026-12-10T03:18:00.000Z',
      refreshTokenExpiresAt: '2027-01-09T03:03:00.000Z',
    });
    expect(sessions.forUser(userId)).toHaveLength(1);
    expect(repo.outbox.map((e) => e.type)).toEqual(['PhoneVerified', 'UserRegistered']);
    expect(stored(repo).signUpTokenHash).toBeNull();
  });

  it('stops account pre-hijacking: a later sign-up voids the earlier token, and needs the code it cannot see', async () => {
    const { signUp, verify, repo, token: ownerToken, clock, sender } = await signedUp();
    clock.advanceMinutes(2);
    // Someone else signs up with the owner's phone and their own password.
    const { verificationToken: otherToken } = await signUp.execute(
      'customer',
      request({ email: 'other@example.com', password: 'not-the-owner' }),
    );
    const codeOnOwnersPhone = sender.lastCodeTo(PHONE)!;

    // The owner types the code from their phone on their own (older) screen: it must not
    // activate the account that now holds someone else's password.
    expect((await rejection(verify.execute({ verificationToken: ownerToken, code: codeOnOwnersPhone }))).code).toBe(
      'SIGN_UP_EXPIRED',
    );
    // The other person never receives the code.
    expect((await rejection(verify.execute({ verificationToken: otherToken, code: '000000' }))).code).toBe(
      'VERIFICATION_CODE_INVALID',
    );
    expect(stored(repo).phoneVerifiedAt).toBeNull();
  });

  it('refuses a token from a finished sign-up', async () => {
    const { verify, token } = await signedUp();
    await verify.execute({ verificationToken: token, code: '111111' });
    expect((await rejection(verify.execute({ verificationToken: token, code: '111111' }))).code).toBe('SIGN_UP_EXPIRED');
  });

  it('counts a wrong code and saves the count (CA-05)', async () => {
    const { verify, repo, token } = await signedUp();
    expect(await rejection(verify.execute({ verificationToken: token, code: '000000' }))).toEqual({
      code: 'VERIFICATION_CODE_INVALID',
      details: { attemptsLeft: 4 },
    });
    expect([...repo.codes.values()][0]?.attempts).toBe(1);
  });

  it('pauses after 5 wrong codes and keeps the pause after a reload (CA-07)', async () => {
    const { verify, token } = await signedUp();
    const attempt = (code: string) => verify.execute({ verificationToken: token, code });
    for (let i = 0; i < 4; i++) await rejection(attempt('000000'));
    expect((await rejection(attempt('000000'))).code).toBe('VERIFICATION_LOCKED');
    expect((await rejection(attempt('111111'))).code).toBe('VERIFICATION_LOCKED');
  });

  it('refuses an expired code (CA-06)', async () => {
    const { verify, token, clock } = await signedUp();
    clock.advanceMinutes(11);
    expect((await rejection(verify.execute({ verificationToken: token, code: '111111' }))).code).toBe(
      'VERIFICATION_CODE_EXPIRED',
    );
  });

  it('only the latest code counts after a resend', async () => {
    const { verify, resend, token, userId, clock } = await signedUp();
    clock.advanceMinutes(1);
    await resend.execute({ verificationToken: token });
    expect((await rejection(verify.execute({ verificationToken: token, code: '111111' }))).code).toBe(
      'VERIFICATION_CODE_INVALID',
    );
    await expect(verify.execute({ verificationToken: token, code: '222222' })).resolves.toMatchObject({ userId });
  });

  it('verifies even when another active account lists the same unconfirmed email', async () => {
    const { verify, repo, token, userId } = await signedUp();
    repo.add(aUser().withId('0193b6f2-7c1e-7000-8000-00000000a099').withPhone('+6281299990000').verified().build());
    await expect(verify.execute({ verificationToken: token, code: '111111' })).resolves.toMatchObject({ userId });
  });

  it('refuses an unknown token', async () => {
    const { verify } = setup();
    expect((await rejection(verify.execute({ verificationToken: 'x'.repeat(43), code: '111111' }))).code).toBe(
      'SIGN_UP_EXPIRED',
    );
  });
});

describe('ResendVerificationCodeUseCase', () => {
  it('sends by SMS when the customer picks Send by SMS (CA-04)', async () => {
    const { signUp, resend, sender, clock } = setup();
    const { verificationToken } = await signUp.execute('customer', request());
    clock.advanceMinutes(1);
    const result = await resend.execute({ verificationToken, channel: 'sms' });
    expect(result.channel).toBe('sms');
    expect(sender.sent.at(-1)).toMatchObject({ channel: 'sms', code: '222222' });
  });

  it('refuses a token that a later sign-up replaced', async () => {
    const { signUp, resend, clock } = setup();
    const { verificationToken: first } = await signUp.execute('customer', request());
    clock.advanceMinutes(2);
    await signUp.execute('customer', request());
    clock.advanceMinutes(2);
    expect((await rejection(resend.execute({ verificationToken: first }))).code).toBe('SIGN_UP_EXPIRED');
  });
});
