import { DomainError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeAccessTokenSigner,
  FakeClock,
  FakeEmailSender,
  InMemoryAdminAuditLog,
  InMemoryEmailLinks,
  InMemorySessions,
  InMemoryUserAccounts,
  fakeHasher,
} from '../../../../test/fakes/identity.fakes.js';
import { ConfirmEmailUseCase } from './confirm-email.use-case.js';
import { ForgotPasswordUseCase } from './forgot-password.use-case.js';
import { RequestEmailConfirmationUseCase } from './request-email-confirmation.use-case.js';
import { PreviewResetLinkUseCase, ResetPasswordUseCase } from './reset-password.use-case.js';
import { SendEmailLinkUseCase } from './send-email-link.use-case.js';
import { SessionIssuer } from './session-issuer.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const EMAIL = 'siti@example.com';

const setup = () => {
  const accounts = new InMemoryUserAccounts();
  const links = new InMemoryEmailLinks(accounts);
  const sessions = new InMemorySessions();
  const clock = new FakeClock(T0);
  const sender = new FakeEmailSender();
  const issuer = new SessionIssuer(sessions, new FakeAccessTokenSigner(clock), clock);
  const user = aUser().withEmail(EMAIL).verified().build();
  accounts.add(user);
  const send = new SendEmailLinkUseCase(accounts, links, sender, clock);
  let events = 0;
  /** Runs what the worker would for each event waiting in the outbox. */
  const runOutbox = async () => {
    for (const event of accounts.outbox.splice(0)) {
      const purpose = event.type === 'PasswordResetRequested' ? 'reset_password' : 'confirm_email';
      const { userId } = event.payload as { userId: string | null };
      if (userId) await send.execute({ eventId: `event-${++events}`, userId, purpose });
    }
  };
  return {
    accounts,
    links,
    sessions,
    clock,
    sender,
    issuer,
    user,
    send,
    runOutbox,
    request: new RequestEmailConfirmationUseCase(accounts, links, clock),
    confirm: new ConfirmEmailUseCase(accounts, links, clock),
    forgot: new ForgotPasswordUseCase(accounts, clock),
    preview: new PreviewResetLinkUseCase(accounts, links, clock),
    reset: new ResetPasswordUseCase(accounts, links, sessions, issuer, fakeHasher, new InMemoryAdminAuditLog(), clock),
  };
};

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('expected a domain error');
};

describe('Email confirmation (CA-14, roadmap 1.4)', () => {
  it('a confirmation link goes out once the account is active, in the user’s language', async () => {
    const { send, sender, user } = setup();
    await send.execute({ eventId: 'registered-1', userId: user.id, purpose: 'confirm_email' });
    expect(sender.sent).toEqual([
      expect.objectContaining({ userId: user.id, to: EMAIL, locale: 'en', kind: 'customer', purpose: 'confirm_email', expiresAt: new Date('2026-12-17T03:00:00.000Z') }),
    ]);
  });

  it('opening the link confirms the email', async () => {
    const { send, sender, confirm, accounts, user } = setup();
    await send.execute({ eventId: 'registered-1', userId: user.id, purpose: 'confirm_email' });
    const result = await confirm.execute({ token: sender.lastTokenTo(EMAIL, 'confirm_email')! });
    expect(result).toEqual({ emailConfirmedAt: T0.toISOString() });
    expect(accounts.users.get(user.id)?.emailConfirmedAt).toEqual(T0);
  });

  it('stores only the token’s hash', async () => {
    const { send, sender, links, user } = setup();
    await send.execute({ eventId: 'registered-1', userId: user.id, purpose: 'confirm_email' });
    const token = sender.lastTokenTo(EMAIL, 'confirm_email')!;
    expect(JSON.stringify([...links.links.values()])).not.toContain(token);
  });

  it('a retried send for the same event sends nothing more; a failed one is sent again with a new link', async () => {
    const { send, sender, user } = setup();
    sender.failNext = true;
    await expect(send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' })).rejects.toThrow('provider refused');
    await send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' });
    await send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' });
    expect(sender.sent).toHaveLength(1);
  });

  it('sends nothing to an email already confirmed', async () => {
    const { send, sender, accounts } = setup();
    const confirmed = aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withPhone('+6281299990001').verified().emailConfirmed().build();
    accounts.add(confirmed);
    await send.execute({ eventId: 'e1', userId: confirmed.id, purpose: 'confirm_email' });
    expect(sender.sent).toHaveLength(0);
  });

  it('resend: asks the worker for a new link; the earlier link stops working', async () => {
    const { send, sender, request, runOutbox, confirm, clock, user } = setup();
    await send.execute({ eventId: 'registered-1', userId: user.id, purpose: 'confirm_email' });
    const first = sender.lastTokenTo(EMAIL, 'confirm_email')!;
    clock.advanceMinutes(2);
    await request.execute(user.id);
    await runOutbox();
    const second = sender.lastTokenTo(EMAIL, 'confirm_email')!;
    expect(second).not.toBe(first);
    expect((await rejection(confirm.execute({ token: first }))).code).toBe('EMAIL_LINK_EXPIRED');
    await expect(confirm.execute({ token: second })).resolves.toBeDefined();
  });

  it('resend: one a minute and five an hour', async () => {
    const { request, runOutbox, clock, user } = setup();
    await request.execute(user.id);
    await runOutbox();
    expect(await rejection(request.execute(user.id))).toEqual({ code: 'EMAIL_RESEND_TOO_SOON', details: { retryAt: '2026-12-10T03:01:00.000Z' } });
    for (let i = 0; i < 4; i++) {
      clock.advanceMinutes(1);
      await request.execute(user.id);
      await runOutbox();
    }
    clock.advanceMinutes(1);
    expect(await rejection(request.execute(user.id))).toEqual({ code: 'EMAIL_SEND_LIMIT', details: { retryAt: '2026-12-10T04:00:00.000Z' } });
  });

  it('resend: never rewrites the account', async () => {
    const { request, accounts, user } = setup();
    const save = vi.spyOn(accounts, 'save');
    await request.execute(user.id);
    expect(save).not.toHaveBeenCalled();
    expect(accounts.outbox.map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
  });

  it('resend: refused once the email is confirmed', async () => {
    const { accounts, request } = setup();
    const confirmed = aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withPhone('+6281299990001').verified().emailConfirmed().build();
    accounts.add(confirmed);
    expect((await rejection(request.execute(confirmed.id))).code).toBe('EMAIL_ALREADY_CONFIRMED');
  });

  it('a link works once, and not after 7 days', async () => {
    const { send, sender, confirm, clock, user, accounts } = setup();
    await send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' });
    const token = sender.lastTokenTo(EMAIL, 'confirm_email')!;
    clock.advanceMinutes(7 * 24 * 60);
    expect((await rejection(confirm.execute({ token }))).code).toBe('EMAIL_LINK_EXPIRED');
    expect(accounts.users.get(user.id)?.emailConfirmedAt).toBeNull();
  });

  it('refuses an unknown token, and a reset token used as a confirmation', async () => {
    const { confirm, forgot, runOutbox, sender, accounts } = setup();
    expect((await rejection(confirm.execute({ token: 'x'.repeat(43) }))).code).toBe('EMAIL_LINK_EXPIRED');
    const confirmed = aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withPhone('+6281299990001').withEmail('budi@example.com').verified().emailConfirmed().build();
    accounts.add(confirmed);
    await forgot.execute('customer', { email: 'budi@example.com' });
    await runOutbox();
    expect((await rejection(confirm.execute({ token: sender.lastTokenTo('budi@example.com', 'reset_password')! }))).code).toBe('EMAIL_LINK_EXPIRED');
  });

  it('an email another account of the kind confirmed first can’t be confirmed again (EMAIL_TAKEN)', async () => {
    const { send, sender, confirm, accounts, user } = setup();
    accounts.add(aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withPhone('+6281299990001').withEmail(EMAIL).verified().emailConfirmed().build());
    await send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' });
    expect((await rejection(confirm.execute({ token: sender.lastTokenTo(EMAIL, 'confirm_email')! }))).code).toBe('EMAIL_TAKEN');
  });
});

describe('Forgot password and reset (CA-11, CA-12, PA-03, roadmap 1.4)', () => {
  const confirmedSetup = () => {
    const s = setup();
    const user = aUser().withId('0193b6f2-7c1e-7000-8000-00000000c001').withPhone('+6281299990001').withEmail('budi@example.com').verified().emailConfirmed().build();
    s.accounts.users.set(user.id, { ...user.props(), passwordHash: 'hashed:old-password' });
    return { ...s, user, email: 'budi@example.com' };
  };

  it('a link says whose account it is (email masked) without being used up', async () => {
    const { forgot, runOutbox, sender, preview, reset, user, email } = confirmedSetup();
    await forgot.execute('customer', { email });
    await runOutbox();
    const token = sender.lastTokenTo(email, 'reset_password')!;

    expect(await preview.execute({ token })).toEqual({ userId: user.id, email: 'b***@example.com' });
    await reset.execute({ token, password: 'new-password' });
    expect((await rejection(preview.execute({ token }))).code).toBe('EMAIL_LINK_EXPIRED');
  });

  it('a confirmation token or an unknown one says nothing about any account', async () => {
    const { send, sender, preview, user } = setup();
    await send.execute({ eventId: 'event-1', userId: user.id, purpose: 'confirm_email' });
    expect((await rejection(preview.execute({ token: sender.lastTokenTo(EMAIL, 'confirm_email')! }))).code).toBe('EMAIL_LINK_EXPIRED');
    expect((await rejection(preview.execute({ token: 'x'.repeat(43) }))).code).toBe('EMAIL_LINK_EXPIRED');
  });

  it('sends a 30-minute reset link to a confirmed email', async () => {
    const { forgot, runOutbox, sender, user, email } = confirmedSetup();
    await forgot.execute('customer', { email });
    await runOutbox();
    expect(sender.sent).toEqual([expect.objectContaining({ userId: user.id, to: email, purpose: 'reset_password', expiresAt: new Date('2026-12-10T03:30:00.000Z') })]);
  });

  it('answers the same and sends nothing for an unknown, unconfirmed or other-kind email', async () => {
    const { forgot, runOutbox, sender, accounts } = confirmedSetup();
    await expect(forgot.execute('customer', { email: 'nobody@example.com' })).resolves.toBeUndefined();
    await expect(forgot.execute('customer', { email: EMAIL })).resolves.toBeUndefined(); // not confirmed
    await expect(forgot.execute('staff', { email: 'budi@example.com' })).resolves.toBeUndefined();
    expect(accounts.outbox.map((e) => e.payload)).toEqual([{ userId: null }, { userId: null }, { userId: null }]);
    await runOutbox();
    expect(sender.sent).toHaveLength(0);
  });

  it('the worker sends no reset link once the email is no longer confirmed (changed after the request)', async () => {
    const { forgot, runOutbox, sender, accounts, user, email } = confirmedSetup();
    await forgot.execute('customer', { email });
    accounts.users.set(user.id, { ...accounts.users.get(user.id)!, email: 'new@example.com', emailConfirmedAt: null });
    await runOutbox();
    expect(sender.sent).toHaveLength(0);
  });

  it('writes one outbox event whatever the email (no timing difference), ids only, and never rewrites the account', async () => {
    const { forgot, accounts, user, email } = confirmedSetup();
    const save = vi.spyOn(accounts, 'save');
    await forgot.execute('customer', { email });
    await forgot.execute('customer', { email: 'nobody@example.com' });
    expect(accounts.outbox.map((e) => e.payload)).toEqual([{ userId: user.id }, { userId: null }]);
    expect(save).not.toHaveBeenCalled();
  });

  it('a wrong password counted meanwhile is kept (forgot password can’t reset the lockout count)', async () => {
    const { forgot, accounts, user, email } = confirmedSetup();
    const find = accounts.findByConfirmedEmail.bind(accounts);
    vi.spyOn(accounts, 'findByConfirmedEmail').mockImplementation(async (kind, e) => {
      const found = await find(kind, e);
      accounts.users.set(user.id, { ...accounts.users.get(user.id)!, failedLogIns: 4 }); // counted after the read
      return found;
    });
    await forgot.execute('customer', { email });
    expect(accounts.users.get(user.id)?.failedLogIns).toBe(4);
  });

  it('quietly sends at most one link a minute and five an hour', async () => {
    const { forgot, runOutbox, sender, clock, email } = confirmedSetup();
    await forgot.execute('customer', { email });
    await forgot.execute('customer', { email });
    await runOutbox();
    expect(sender.sent).toHaveLength(1);
    for (let i = 0; i < 6; i++) {
      clock.advanceMinutes(2);
      await forgot.execute('customer', { email });
      await runOutbox();
    }
    expect(sender.sent).toHaveLength(5);
  });

  it('the link sets a new password, ends every session and ends a lockout', async () => {
    const { forgot, runOutbox, sender, reset, accounts, sessions, issuer, user, email } = confirmedSetup();
    for (let i = 0; i < 5; i++) user.startLogInAttempt(T0);
    accounts.users.set(user.id, { ...user.props(), passwordHash: 'hashed:old-password' });
    await issuer.start(user);
    await issuer.start(user);
    await forgot.execute('customer', { email });
    await runOutbox();
    const session = await reset.execute({ token: sender.lastTokenTo(email, 'reset_password')!, password: 'new-password' });
    expect(accounts.users.get(user.id)).toMatchObject({ passwordHash: 'hashed:new-password', failedLogIns: 0, logInLockedUntil: null });
    // The device that set the password is logged in; every other session has ended.
    expect(session).toMatchObject({ userId: user.id, accessToken: expect.any(String), refreshToken: expect.any(String) });
    expect(sessions.forUser(user.id).map((s) => s.endReason)).toEqual(['password_reset', 'password_reset', null]);
  });

  it('a reset link works once, for 30 minutes, and only the newest one (CA-12)', async () => {
    const { forgot, runOutbox, sender, reset, clock, email } = confirmedSetup();
    await forgot.execute('customer', { email });
    await runOutbox();
    const first = sender.lastTokenTo(email, 'reset_password')!;
    clock.advanceMinutes(2);
    await forgot.execute('customer', { email });
    await runOutbox();
    const second = sender.lastTokenTo(email, 'reset_password')!;
    expect((await rejection(reset.execute({ token: first, password: 'new-password' }))).code).toBe('EMAIL_LINK_EXPIRED');
    await reset.execute({ token: second, password: 'new-password' });
    expect((await rejection(reset.execute({ token: second, password: 'other-password' }))).code).toBe('EMAIL_LINK_EXPIRED');

    clock.advanceMinutes(2);
    await forgot.execute('customer', { email });
    await runOutbox();
    const third = sender.lastTokenTo(email, 'reset_password')!;
    clock.advanceMinutes(30);
    expect((await rejection(reset.execute({ token: third, password: 'new-password' }))).code).toBe('EMAIL_LINK_EXPIRED');
  });

  it('a confirmation token can’t reset a password', async () => {
    const { send, sender, reset, user } = setup();
    await send.execute({ eventId: 'e1', userId: user.id, purpose: 'confirm_email' });
    expect((await rejection(reset.execute({ token: sender.lastTokenTo(EMAIL, 'confirm_email')!, password: 'new-password' }))).code).toBe('EMAIL_LINK_EXPIRED');
  });
});
