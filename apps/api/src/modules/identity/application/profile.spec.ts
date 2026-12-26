import type { AuthUser } from '../../../shared/application/auth-user.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import {
  FakeClock,
  FakeDeletionChecks,
  FakeEmailSender,
  FakeVerificationSender,
  InMemoryAddressBooks,
  InMemoryAdminAuditLog,
  InMemoryEmailLinks,
  InMemoryPushTokens,
  InMemorySessions,
  InMemoryUserAccounts,
  fakeHasher,
  fixedCodes,
} from '../../../../test/fakes/identity.fakes.js';
import { FakeAccessTokenSigner } from '../../../../test/fakes/identity.fakes.js';
import { Session } from '../domain/session.js';
import { ConfirmEmailUseCase } from './confirm-email.use-case.js';
import { ChangeEmailUseCase } from './change-email.use-case.js';
import { ChangePasswordUseCase } from './change-password.use-case.js';
import { ConfirmPhoneChangeUseCase, RequestPhoneChangeUseCase } from './change-phone.use-case.js';
import { DeleteAccountUseCase } from './delete-account.use-case.js';
import { PasswordCheck } from './password-check.js';
import { GetProfileUseCase, UpdateProfileUseCase } from './profile.use-case.js';
import { PushTokensUseCase } from './push-tokens.use-case.js';
import { ResetPasswordUseCase } from './reset-password.use-case.js';
import { SavedAddressesUseCase } from './saved-addresses.use-case.js';
import { SendEmailLinkUseCase } from './send-email-link.use-case.js';
import { SessionIssuer } from './session-issuer.js';
import { VerificationCodeIssuer } from './verification-code-issuer.js';

const T0 = new Date('2026-12-10T03:00:00.000Z');
const PASSWORD = 'secret-pass';
const NEW_PHONE = '+6281399998888';

const rejection = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof RuleViolationError) return { code: error.code, details: error.details };
    throw error;
  }
  throw new Error('expected a rule violation');
};

const setup = () => {
  const accounts = new InMemoryUserAccounts();
  const sessions = new InMemorySessions();
  accounts.sessions = sessions;
  const clock = new FakeClock(T0);
  const sender = new FakeVerificationSender();
  const emails = new FakeEmailSender();
  const links = new InMemoryEmailLinks(accounts);
  const check = new PasswordCheck(accounts, fakeHasher, clock);
  const issuer = new VerificationCodeIssuer(accounts, sender, fixedCodes('111111', '222222'), clock);
  const checks = new FakeDeletionChecks();
  const user = aUser().verified().emailConfirmed().build();
  user.changePassword(`hashed:${PASSWORD}`);
  accounts.add(user);
  // This device and another one.
  const here = Session.start({ id: 's-here', userId: user.id, kind: 'customer', now: T0 });
  const other = Session.start({ id: 's-other', userId: user.id, kind: 'customer', now: T0 });
  for (const s of [here, other]) sessions.sessions.set(s.id, s.props());
  const auth: AuthUser = { userId: user.id, kind: 'customer', sessionId: here.id };
  const stored = () => accounts.users.get(user.id)!;
  const endedReasons = () => sessions.forUser(user.id).map((s) => [s.id, s.endReason]);
  return {
    accounts, sessions, clock, sender, emails, links, checks, user, auth, stored, endedReasons,
    getProfile: new GetProfileUseCase(accounts),
    updateProfile: new UpdateProfileUseCase(accounts),
    changeEmail: new ChangeEmailUseCase(accounts, links, check, clock),
    sendLink: new SendEmailLinkUseCase(accounts, links, emails, clock),
    confirmEmail: new ConfirmEmailUseCase(accounts, links, clock),
    changePassword: new ChangePasswordUseCase(accounts, check, fakeHasher, sessions, links, clock),
    resetPassword: new ResetPasswordUseCase(accounts, links, sessions, new SessionIssuer(sessions, new FakeAccessTokenSigner(clock), clock), fakeHasher, new InMemoryAdminAuditLog(), clock),
    requestPhone: new RequestPhoneChangeUseCase(accounts, check, issuer),
    confirmPhone: new ConfirmPhoneChangeUseCase(accounts, sessions, clock),
    deleteAccount: new DeleteAccountUseCase(accounts, check, checks, clock),
  };
};

describe('PasswordCheck (asked again before account changes)', () => {
  it('a wrong password is WRONG_PASSWORD with the tries left, and counts toward the log-in lockout', async () => {
    const t = setup();
    expect(await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: 'nope' }))).toEqual({
      code: 'WRONG_PASSWORD',
      details: { attemptsLeft: 4 },
    });
    for (let i = 0; i < 3; i++) await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: 'nope' }));
    expect((await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: 'nope' }))).code).toBe('LOG_IN_LOCKED');
    // Locked: even the right password waits.
    expect((await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD }))).code).toBe('LOG_IN_LOCKED');
  });

  it('the right password resets the count', async () => {
    const t = setup();
    await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: 'nope' }));
    await t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD });
    expect(t.stored().failedLogIns).toBe(0);
  });
});

describe('Profile (PA-04)', () => {
  it('shows the account details', async () => {
    const t = setup();
    expect(await t.getProfile.execute(t.auth.userId)).toEqual({
      userId: t.user.id,
      kind: 'customer',
      name: 'Siti Rahma',
      phone: '+6281234567890',
      email: 'siti@example.com',
      emailConfirmed: true,
      pendingEmail: null,
      locale: 'en',
      ban: null,
      warnings: [],
    });
  });

  it('a banned, warned customer sees the ban and Sernus’s warnings, newest first (13.3)', async () => {
    const t = setup();
    const user = (await t.accounts.findById(t.user.id))!;
    const first = user.warn({ warningId: 'w1', reason: 'no_shows', note: null, now: T0 });
    await t.accounts.saveWarning(user, first, null, []);
    const second = user.warn({ warningId: 'w2', reason: 'abusive_behaviour', note: 'Rude to the technician', now: new Date(T0.getTime() + 60_000) });
    await t.accounts.saveWarning(user, second, null, []);
    user.ban({ reason: 'abusive_behaviour', note: 'Repeated threats', now: T0 });
    await t.accounts.saveBan(user, null, []);
    const profile = await t.getProfile.execute(t.auth.userId);
    expect(profile.ban).toEqual({ reason: 'abusive_behaviour', note: 'Repeated threats', at: T0.toISOString() });
    expect(profile.warnings.map((w) => w.id)).toEqual(['w2', 'w1']);
  });

  it('edits the name and the language', async () => {
    const t = setup();
    const profile = await t.updateProfile.execute(t.auth.userId, { name: 'Siti R.', locale: 'id' });
    expect(profile).toMatchObject({ name: 'Siti R.', locale: 'id' });
    expect(t.stored()).toMatchObject({ name: 'Siti R.', locale: 'id' });
  });
});

describe('Change email', () => {
  it('keeps the confirmed email in use, sends the link to the new one, and confirming it switches', async () => {
    const t = setup();
    await t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD });
    expect(t.stored()).toMatchObject({ email: 'siti@example.com', pendingEmail: 'new@example.com' });

    const [event] = t.accounts.outbox;
    expect(event?.type).toBe('EmailConfirmationRequested');
    await t.sendLink.execute({ eventId: 'e1', userId: t.user.id, purpose: 'confirm_email' });
    expect(t.emails.sent.map((m) => m.to)).toEqual(['new@example.com']);

    await t.confirmEmail.execute({ token: t.emails.sent[0]!.token });
    expect(t.stored()).toMatchObject({ email: 'new@example.com', pendingEmail: null });
  });

  it('a reset link still goes to the confirmed email while a change waits', async () => {
    const t = setup();
    await t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD });
    await t.sendLink.execute({ eventId: 'e2', userId: t.user.id, purpose: 'reset_password' });
    expect(t.emails.sent.map((m) => m.to)).toEqual(['siti@example.com']);
  });

  it('within a minute of the last link: EMAIL_RESEND_TOO_SOON with when to retry, and nothing changes', async () => {
    const t = setup();
    await t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD });
    await t.sendLink.execute({ eventId: 'e1', userId: t.user.id, purpose: 'confirm_email' });
    t.clock.advanceMinutes(0.5);
    expect(await rejection(t.changeEmail.execute(t.auth.userId, { email: 'other@example.com', password: PASSWORD }))).toEqual({
      code: 'EMAIL_RESEND_TOO_SOON',
      details: { retryAt: '2026-12-10T03:01:00.000Z' },
    });
    expect(t.stored().pendingEmail).toBe('new@example.com');
  });

  it('a wrong password changes nothing and sends nothing', async () => {
    const t = setup();
    await rejection(t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: 'nope' }));
    expect(t.stored().pendingEmail).toBeNull();
    expect(t.accounts.outbox).toEqual([]);
  });
});

describe('Reset links sent before an account change stop working', () => {
  const resetLink = async (t: ReturnType<typeof setup>, eventId: string) => {
    await t.sendLink.execute({ eventId, userId: t.user.id, purpose: 'reset_password' });
    return t.emails.sent.at(-1)!.token;
  };

  it('a reset link to the old email stops working once a new email is confirmed', async () => {
    const t = setup();
    const token = await resetLink(t, 'r1');
    await t.changeEmail.execute(t.auth.userId, { email: 'new@example.com', password: PASSWORD });
    await t.sendLink.execute({ eventId: 'c1', userId: t.user.id, purpose: 'confirm_email' });
    await t.confirmEmail.execute({ token: t.emails.sent.at(-1)!.token });
    await expect(t.resetPassword.execute({ token, password: 'taken-over' })).rejects.toThrow('Ask for a new link');
    expect(t.stored().passwordHash).toBe(`hashed:${PASSWORD}`);
  });

  it('a reset link stops working once the password is changed', async () => {
    const t = setup();
    const token = await resetLink(t, 'r2');
    await t.changePassword.execute(t.auth, { currentPassword: PASSWORD, newPassword: 'brand-new-pass' });
    await expect(t.resetPassword.execute({ token, password: 'taken-over' })).rejects.toThrow();
    expect(t.stored().passwordHash).toBe('hashed:brand-new-pass');
  });
});

describe('Change password', () => {
  it('sets the new password and logs out every other device, keeping this one', async () => {
    const t = setup();
    await t.changePassword.execute(t.auth, { currentPassword: PASSWORD, newPassword: 'brand-new-pass' });
    expect(t.stored().passwordHash).toBe('hashed:brand-new-pass');
    expect(t.endedReasons()).toEqual([
      ['s-here', null],
      ['s-other', 'password_changed'],
    ]);
  });

  it('a wrong current password changes nothing', async () => {
    const t = setup();
    expect((await rejection(t.changePassword.execute(t.auth, { currentPassword: 'nope', newPassword: 'brand-new-pass' }))).code).toBe('WRONG_PASSWORD');
    expect(t.stored().passwordHash).toBe(`hashed:${PASSWORD}`);
    expect(t.endedReasons()).toEqual([
      ['s-here', null],
      ['s-other', null],
    ]);
  });
});

describe('Change phone (CA-15)', () => {
  const banStored = (t: ReturnType<typeof setup>) => () => t.accounts.users.set(t.user.id, { ...t.stored(), ban: { reason: 'abusive_behaviour', note: null, at: T0 } });

  it('a banned customer can’t change it (security review of 13.3): the old number would be free to sign up again', async () => {
    const t = setup();
    banStored(t)();
    await expect(t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD })).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect(t.sender.lastCodeTo(NEW_PHONE)).toBeUndefined();
  });

  it('a code asked for before the ban, or a ban landing while it is entered, changes nothing', async () => {
    const t = setup();
    await t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD });
    const read = t.accounts.findById.bind(t.accounts);
    t.accounts.findById = async (id: string) => {
      const user = await read(id);
      banStored(t)();
      return user;
    };
    await expect(t.confirmPhone.execute(t.auth, { code: '111111' })).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect(t.stored().phone).toBe('+6281234567890');
    expect(t.accounts.outbox).toEqual([]);
    // Banned before the code is entered: refused by the account itself.
    t.accounts.findById = read;
    await expect(t.confirmPhone.execute(t.auth, { code: '111111' })).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
  });

  it('sends a code to the new number; the right code switches the phone and logs out other devices', async () => {
    const t = setup();
    const sent = await t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD });
    expect(sent.channel).toBe('whatsapp');
    expect(t.sender.lastCodeTo(NEW_PHONE)).toBe('111111');
    expect(t.stored().phone).toBe('+6281234567890');

    expect(await t.confirmPhone.execute(t.auth, { code: '111111' })).toEqual({ phone: NEW_PHONE });
    expect(t.stored().phone).toBe(NEW_PHONE);
    expect(t.accounts.outbox).toMatchObject([{ type: 'PhoneVerified', payload: { userId: t.user.id, purpose: 'change_phone' } }]);
    expect(t.endedReasons()).toEqual([
      ['s-here', null],
      ['s-other', 'phone_changed'],
    ]);
  });

  it('a wrong code is counted and changes nothing', async () => {
    const t = setup();
    await t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD });
    expect(await rejection(t.confirmPhone.execute(t.auth, { code: '999999' }))).toEqual({
      code: 'VERIFICATION_CODE_INVALID',
      details: { attemptsLeft: 4 },
    });
    expect(t.stored().phone).toBe('+6281234567890');
  });

  it('a code works once', async () => {
    const t = setup();
    await t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD });
    await t.confirmPhone.execute(t.auth, { code: '111111' });
    expect((await rejection(t.confirmPhone.execute(t.auth, { code: '111111' }))).code).toBe('VERIFICATION_CODE_EXPIRED');
  });

  it('without a code asked for first: PHONE_CHANGE_EXPIRED', async () => {
    const t = setup();
    expect((await rejection(t.confirmPhone.execute(t.auth, { code: '111111' }))).code).toBe('PHONE_CHANGE_EXPIRED');
  });

  it('refuses a number another active account of the kind has, without sending a code', async () => {
    const t = setup();
    t.accounts.add(aUser().withId('0193b6f2-7c1e-7000-8000-00000000b002').withPhone(NEW_PHONE).verified().build());
    expect((await rejection(t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD }))).code).toBe('PHONE_TAKEN');
    expect(t.sender.sent).toEqual([]);
  });

  it('takes a number held only by an unverified sign-up (nobody proved they own it)', async () => {
    const t = setup();
    t.accounts.add(aUser().withId('0193b6f2-7c1e-7000-8000-00000000b003').withPhone(NEW_PHONE).build());
    await t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: PASSWORD });
    await t.confirmPhone.execute(t.auth, { code: '111111' });
    expect(t.stored().phone).toBe(NEW_PHONE);
    expect(t.accounts.users.has('0193b6f2-7c1e-7000-8000-00000000b003')).toBe(false);
  });

  it('refuses the current number, and a wrong password, without sending a code', async () => {
    const t = setup();
    expect((await rejection(t.requestPhone.execute(t.auth.userId, { phone: '+6281234567890', password: PASSWORD }))).code).toBe('PHONE_UNCHANGED');
    expect((await rejection(t.requestPhone.execute(t.auth.userId, { phone: NEW_PHONE, password: 'nope' }))).code).toBe('WRONG_PASSWORD');
    expect(t.sender.sent).toEqual([]);
  });
});

describe('Delete account (CA-18, CA-19, GAP-13)', () => {
  it('deletes the account, ends every session and raises UserDeleted', async () => {
    const t = setup();
    await t.deleteAccount.execute(t.auth, { password: PASSWORD });
    expect(t.accounts.deleted.has(t.user.id)).toBe(true);
    expect(t.endedReasons()).toEqual([
      ['s-here', 'account_deleted'],
      ['s-other', 'account_deleted'],
    ]);
    expect(t.accounts.outbox).toMatchObject([{ type: 'UserDeleted', payload: { userId: t.user.id, kind: 'customer' } }]);
  });

  it('is blocked while something else needs the account, before the password is checked', async () => {
    const t = setup();
    t.checks.blockers.set(t.user.id, 'ongoing_service');
    expect(await rejection(t.deleteAccount.execute(t.auth, { password: PASSWORD }))).toEqual({
      code: 'ACCOUNT_DELETION_BLOCKED',
      details: { reason: 'ongoing_service' },
    });
    expect(t.accounts.deleted.size).toBe(0);
  });

  it('a banned customer can’t delete it themselves (security review of 13.3): it would free the phone to sign up again', async () => {
    const t = setup();
    const user = (await t.accounts.findById(t.user.id))!;
    user.ban({ reason: 'abusive_behaviour', note: null, now: T0 });
    await t.accounts.saveBan(user, null, []);
    expect(await rejection(t.deleteAccount.execute(t.auth, { password: PASSWORD }))).toEqual({
      code: 'ACCOUNT_DELETION_BLOCKED',
      details: { reason: 'banned' },
    });
    expect(t.accounts.deleted.size).toBe(0);
  });

  it('a ban landing while the account is being deleted wins: nothing is deleted', async () => {
    const t = setup();
    const read = t.accounts.findById.bind(t.accounts);
    t.accounts.findById = async (id: string) => {
      const user = await read(id);
      t.accounts.users.set(t.user.id, { ...t.stored(), ban: { reason: 'abusive_behaviour', note: null, at: T0 } });
      return user;
    };
    expect(await rejection(t.deleteAccount.execute(t.auth, { password: PASSWORD }))).toEqual({ code: 'ACCOUNT_DELETION_BLOCKED', details: { reason: 'banned' } });
    expect(t.accounts.deleted.size).toBe(0);
    expect(t.endedReasons()).toEqual([
      ['s-here', null],
      ['s-other', null],
    ]);
  });

  it('a wrong password deletes nothing', async () => {
    const t = setup();
    expect((await rejection(t.deleteAccount.execute(t.auth, { password: 'nope' }))).code).toBe('WRONG_PASSWORD');
    expect(t.accounts.deleted.size).toBe(0);
  });
});

describe('Saved addresses (CA-16)', () => {
  const home = { label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2383, lng: 106.9756 };
  const setupBook = () => {
    const books = new InMemoryAddressBooks();
    const clock = new FakeClock(T0);
    return { books, clock, addresses: new SavedAddressesUseCase(books, clock) };
  };

  it('adds, lists (default first), edits and removes', async () => {
    const { addresses, clock } = setupBook();
    const first = await addresses.add('u1', home);
    clock.advanceMinutes(1);
    const second = await addresses.add('u1', { ...home, label: 'Office', makeDefault: true });
    expect((await addresses.list('u1')).map((a) => [a.label, a.isDefault])).toEqual([
      ['Office', true],
      ['Home', false],
    ]);
    await addresses.update('u1', first.id, { label: 'Rumah', note: 'Blue gate' });
    await addresses.remove('u1', second.id);
    expect(await addresses.list('u1')).toEqual([{ id: first.id, ...home, label: 'Rumah', note: 'Blue gate', isDefault: true }]);
  });

  it("another customer's address is not found", async () => {
    const { addresses } = setupBook();
    const mine = await addresses.add('u1', home);
    await expect(addresses.remove('u2', mine.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Push tokens', () => {
  it('one token per device; the same token on another session moves there', async () => {
    const tokens = new InMemoryPushTokens();
    const push = new PushTokensUseCase(tokens, new FakeClock(T0));
    await push.register({ userId: 'u1', kind: 'customer', sessionId: 's1' }, { token: 'fcm-a', platform: 'android' });
    await push.register({ userId: 'u1', kind: 'customer', sessionId: 's1' }, { token: 'fcm-b', platform: 'android' });
    await push.register({ userId: 'u2', kind: 'customer', sessionId: 's2' }, { token: 'fcm-b', platform: 'android' });
    expect([...tokens.rows.values()].map((r) => [r.sessionId, r.userId, r.token])).toEqual([['s2', 'u2', 'fcm-b']]);
    await push.remove({ userId: 'u2', kind: 'customer', sessionId: 's2' });
    expect(tokens.rows.size).toBe(0);
  });
});
