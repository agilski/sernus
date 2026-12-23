import { RuleViolationError } from '../../../shared/domain/errors.js';
import { aUser } from '../../../../test/builders/user.builder.js';
import { User } from './user.js';

const NOW = new Date('2026-12-10T03:00:00.000Z');
const LATER = new Date('2026-12-10T03:05:00.000Z');

const signUp = () =>
  User.signUp({
    id: '0193b6f2-7c1e-7000-8000-00000000a001',
    kind: 'customer',
    phone: '+6281234567890',
    name: 'Siti Rahma',
    email: 'siti@example.com',
    passwordHash: '$argon2id$hash',
    locale: 'en',
    signUpTokenHash: 'attempt-1-hash',
    now: NOW,
  });

const ruleCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof RuleViolationError) return error.code;
    throw error;
  }
  return undefined;
};

describe('User.signUp (CA-03)', () => {
  it('creates an account that is not active until the phone is verified', () => {
    const user = signUp();
    expect(user.isActive).toBe(false);
    expect(user.props()).toMatchObject({ phoneVerifiedAt: null, emailConfirmedAt: null, termsAcceptedAt: NOW });
  });

  it('keeps the hash of the sign-up attempt token: only that attempt can verify', () => {
    expect(signUp().props().signUpTokenHash).toBe('attempt-1-hash');
  });

  it('raises no event yet: the account exists only once the phone is verified', () => {
    expect(signUp().pullEvents()).toEqual([]);
  });

  it('refuses a phone that is not a normalized Indonesian mobile number', () => {
    expect(ruleCode(() => User.signUp({ ...signUp().props(), signUpTokenHash: 'h', phone: '0812345678', now: NOW }))).toBe('INVALID_PHONE');
  });
});

describe('User.verifyPhone', () => {
  it('activates the account and raises UserRegistered and PhoneVerified', () => {
    const user = aUser().build();
    user.verifyPhone(LATER);
    expect(user.isActive).toBe(true);
    expect(user.props().phoneVerifiedAt).toEqual(LATER);
    expect(user.pullEvents()).toEqual([
      { type: 'PhoneVerified', occurredAt: LATER, payload: { userId: user.id, purpose: 'sign_up' } },
      { type: 'UserRegistered', occurredAt: LATER, payload: { userId: user.id, kind: 'customer', locale: 'en' } },
    ]);
  });

  it('forgets the sign-up attempt token once the phone is verified', () => {
    const user = aUser().withSignUpTokenHash('attempt-1-hash').build();
    user.verifyPhone(LATER);
    expect(user.props().signUpTokenHash).toBeNull();
  });

  it('refuses a phone that is already verified', () => {
    expect(ruleCode(() => aUser().verified().build().verifyPhone(LATER))).toBe('PHONE_ALREADY_VERIFIED');
  });
});

describe('User.restartSignUp', () => {
  it('lets someone sign up again over an account that was never verified (nobody owns the phone yet)', () => {
    const user = aUser().withSignUpTokenHash('attempt-1-hash').build();
    user.restartSignUp({
      name: 'Budi',
      email: 'budi@example.com',
      passwordHash: '$argon2id$new',
      locale: 'id',
      signUpTokenHash: 'attempt-2-hash',
      now: LATER,
    });
    expect(user.props()).toMatchObject({
      name: 'Budi',
      email: 'budi@example.com',
      passwordHash: '$argon2id$new',
      locale: 'id',
      termsAcceptedAt: LATER,
      // The earlier attempt's token stops working: its holder can no longer verify these new details.
      signUpTokenHash: 'attempt-2-hash',
    });
  });

  it('refuses a verified account: offer log in or forgot password (CA-08)', () => {
    const user = aUser().verified().build();
    expect(
      ruleCode(() => user.restartSignUp({ name: 'Budi', email: 'b@example.com', passwordHash: 'h', locale: 'en', signUpTokenHash: 't', now: LATER })),
    ).toBe('PHONE_TAKEN');
  });
});

describe('User log-in lockout (CA-10, PA-02)', () => {
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
  /** n attempts with a wrong password; returns the last answer. */
  const wrongTimes = (user: User, n: number, when = at(0)) => {
    let last;
    for (let i = 0; i < n; i++) {
      user.startLogInAttempt(when);
      last = user.wrongPassword(when);
    }
    return last;
  };

  it('counts the attempt before the password is checked, so a guess is never free', () => {
    const user = aUser().verified().build();
    user.startLogInAttempt(at(0));
    expect(user.props().failedLogIns).toBe(1);
  });

  it('a wrong password says the password was wrong', () => {
    const user = aUser().verified().build();
    expect(wrongTimes(user, 1)?.code).toBe('INVALID_CREDENTIALS');
  });

  it('pauses log in for 15 minutes on the 5th wrong password', () => {
    const user = aUser().verified().build();
    const error = wrongTimes(user, 5);
    expect(error?.code).toBe('LOG_IN_LOCKED');
    expect(error?.details).toEqual({ retryAt: at(15).toISOString() });
    expect(ruleCode(() => user.startLogInAttempt(at(14)))).toBe('LOG_IN_LOCKED');
  });

  it('lets the person try again after the 15 minutes, starting a fresh count', () => {
    const user = aUser().verified().build();
    wrongTimes(user, 5);
    user.startLogInAttempt(at(15));
    expect(user.props()).toMatchObject({ failedLogIns: 1, logInLockedUntil: null });
  });

  it('the right password on the 5th attempt still logs in and clears the count', () => {
    const user = aUser().verified().build();
    wrongTimes(user, 4);
    user.startLogInAttempt(at(0));
    user.logInSucceeded();
    expect(user.props()).toMatchObject({ failedLogIns: 0, logInLockedUntil: null });
  });

  it('remembers the count it was read with, so attempts sent at once are each counted', () => {
    const user = User.restore({ ...aUser().verified().props(), failedLogIns: 2 });
    user.startLogInAttempt(at(0));
    expect(user.loadedFailedLogIns).toBe(2);
    expect(user.props().failedLogIns).toBe(3);
  });
});

describe('User email and password reset (roadmap 1.4)', () => {
  const codeOf = (fn: () => unknown) => {
    try {
      fn();
    } catch (error) {
      if (error instanceof Error && 'code' in error) return (error as { code: string }).code;
      throw error;
    }
    return undefined;
  };

  it('asking for a confirmation link raises an event, and says so when already confirmed', () => {
    const user = aUser().verified().build();
    user.requestEmailConfirmation(LATER);
    expect(user.pullEvents()).toEqual([{ type: 'EmailConfirmationRequested', occurredAt: LATER, payload: { userId: user.id } }]);
    expect(codeOf(() => aUser().verified().emailConfirmed().build().requestEmailConfirmation(LATER))).toBe('EMAIL_ALREADY_CONFIRMED');
  });

  it('confirms the email the link was sent to, not an email changed since', () => {
    const user = aUser().verified().withEmail('siti@example.com').build();
    expect(codeOf(() => user.confirmEmail('old@example.com', LATER))).toBe('EMAIL_LINK_EXPIRED');
    user.confirmEmail('siti@example.com', LATER);
    expect(user.props().emailConfirmedAt).toEqual(LATER);
  });

  it('asking for a password reset raises an event', () => {
    const user = aUser().verified().emailConfirmed().build();
    user.requestPasswordReset(LATER);
    expect(user.pullEvents()).toEqual([{ type: 'PasswordResetRequested', occurredAt: LATER, payload: { userId: user.id } }]);
  });

  it('a new password also ends a log-in lockout', () => {
    const user = aUser().verified().emailConfirmed().build();
    for (let i = 0; i < 5; i++) user.startLogInAttempt(NOW);
    user.resetPassword('$argon2id$new');
    expect(user.props()).toMatchObject({ passwordHash: '$argon2id$new', failedLogIns: 0, logInLockedUntil: null });
  });
});

describe('User profile (roadmap 1.5)', () => {
  const active = () => aUser().verified();

  it('edits the name and the language', () => {
    const user = active().build();
    user.editProfile({ name: 'Siti R.', locale: 'id' });
    expect(user.props()).toMatchObject({ name: 'Siti R.', locale: 'id' });
  });

  it('replaces an unconfirmed email at once and asks for a confirmation link to it', () => {
    const user = active().build();
    user.changeEmail('new@example.com', NOW);
    expect(user.props()).toMatchObject({ email: 'new@example.com', pendingEmail: null, emailConfirmedAt: null });
    expect(user.pullEvents().map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
  });

  it('keeps a confirmed email until the new one is confirmed (forgot password still reaches the old one)', () => {
    const user = active().emailConfirmed().build();
    user.changeEmail('new@example.com', NOW);
    expect(user.props()).toMatchObject({ email: 'siti@example.com', pendingEmail: 'new@example.com', emailConfirmedAt: NOW });
    expect(user.emailToConfirm).toBe('new@example.com');
    expect(user.pullEvents().map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
  });

  it('confirming the pending email makes it the account email', () => {
    const user = active().emailConfirmed().build();
    user.changeEmail('new@example.com', NOW);
    user.confirmEmail('new@example.com', LATER);
    expect(user.props()).toMatchObject({ email: 'new@example.com', pendingEmail: null, emailConfirmedAt: LATER });
  });

  it('a link for an email replaced by a later change no longer works', () => {
    const user = active().emailConfirmed().build();
    user.changeEmail('first@example.com', NOW);
    user.changeEmail('second@example.com', NOW);
    expect(() => user.confirmEmail('first@example.com', LATER)).toThrow('another email');
  });

  it('going back to the confirmed email cancels the pending change, without sending anything', () => {
    const user = active().emailConfirmed().build();
    user.changeEmail('new@example.com', NOW);
    user.pullEvents();
    user.changeEmail('siti@example.com', NOW);
    expect(user.props()).toMatchObject({ email: 'siti@example.com', pendingEmail: null });
    expect(user.pullEvents()).toEqual([]);
  });

  it('a pending email can have its link sent again', () => {
    const user = active().emailConfirmed().build();
    user.changeEmail('new@example.com', NOW);
    user.pullEvents();
    user.requestEmailConfirmation(LATER);
    expect(user.pullEvents().map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
  });

  it('changes the phone to a verified new number', () => {
    const user = active().build();
    user.changePhone('+6281399998888', NOW);
    expect(user.props().phone).toBe('+6281399998888');
    expect(user.pullEvents()).toMatchObject([{ type: 'PhoneVerified', payload: { userId: user.id, purpose: 'change_phone' } }]);
  });

  it('refuses a new phone that is the current one or not an Indonesian mobile', () => {
    expect(ruleCode(() => active().build().changePhone('+6281234567890', NOW))).toBe('PHONE_UNCHANGED');
    expect(ruleCode(() => active().build().changePhone('+62215551234', NOW))).toBe('INVALID_PHONE');
  });

  it('a banned customer keeps their phone (security review of 13.3): a change would free it to sign up again', () => {
    const user = active().build();
    user.ban({ reason: 'abusive_behaviour', note: null, now: NOW });
    expect(() => user.changePhone('+6281399998888', NOW)).toThrow(expect.objectContaining({ code: 'CUSTOMER_BANNED' }));
    expect(user.props().phone).toBe('+6281234567890');
  });

  it('sets a new password', () => {
    const user = active().build();
    user.changePassword('$argon2id$new');
    expect(user.props().passwordHash).toBe('$argon2id$new');
  });

  it('deleting the account raises UserDeleted with ids only', () => {
    const user = active().build();
    user.delete(NOW);
    expect(user.pullEvents()).toEqual([{ type: 'UserDeleted', occurredAt: NOW, payload: { userId: user.id, kind: 'customer' } }]);
  });
});

describe('Sernus admin account (SA-01)', () => {
  const admin = () =>
    User.createAdmin({ id: '0193b6f2-7c1e-7000-8000-00000000ad01', email: 'ops@sernus.id', name: 'Zahid', passwordHash: '$argon2id$hash', now: NOW });

  it('logs in by email: no phone, the email confirmed from the start, active at once', () => {
    const user = admin();
    expect(user.props()).toMatchObject({ kind: 'admin', phone: null, email: 'ops@sernus.id', emailConfirmedAt: NOW, phoneVerifiedAt: null });
    expect(user.isActive).toBe(true);
  });

  it('has the same log-in lockout', () => {
    const user = admin();
    for (let i = 0; i < 5; i++) user.startLogInAttempt(NOW);
    expect(ruleCode(() => user.startLogInAttempt(LATER))).toBe('LOG_IN_LOCKED');
  });

  it('raises no sign-up events', () => {
    expect(admin().pullEvents()).toEqual([]);
  });
});

describe('Account support by Sernus (13.3)', () => {
  it('unlocks a paused log in, and says so when nothing is paused', () => {
    const user = aUser().verified().build();
    for (let i = 0; i < 5; i++) user.startLogInAttempt(NOW);
    user.unlockLogIn(LATER);
    expect(user.props()).toMatchObject({ failedLogIns: 0, logInLockedUntil: null });
    expect(ruleCode(() => user.unlockLogIn(LATER))).toBe('NOT_LOCKED');
  });

  it('a lockout that already ran out is not locked', () => {
    const user = aUser().verified().build();
    for (let i = 0; i < 5; i++) user.startLogInAttempt(NOW);
    expect(ruleCode(() => user.unlockLogIn(new Date(NOW.getTime() + 15 * 60_000)))).toBe('NOT_LOCKED');
  });

  it('a new email applies at once, unconfirmed, with a link to it and a notice to the old confirmed email', () => {
    const user = aUser().verified().withEmail('old@example.com').emailConfirmed().build();
    const notified = user.changeEmailBySupport('new@example.com', 'notice-1', LATER);
    expect(notified).toBe('old@example.com');
    expect(user.props()).toMatchObject({ email: 'new@example.com', emailConfirmedAt: null, pendingEmail: null });
    expect(user.emailToConfirm).toBe('new@example.com');
    expect(user.pullEvents()).toEqual([
      { type: 'EmailConfirmationRequested', occurredAt: LATER, payload: { userId: user.id } },
      { type: 'EmailChangedBySupport', occurredAt: LATER, payload: { userId: user.id, noticeId: 'notice-1' } },
    ]);
  });

  it('an unconfirmed old email gets no notice (it may be a typo someone else owns)', () => {
    const user = aUser().verified().withEmail('typo@example.com').build();
    expect(user.changeEmailBySupport('right@example.com', 'notice-1', LATER)).toBeNull();
    expect(user.pullEvents().map((e) => e.type)).toEqual(['EmailConfirmationRequested']);
  });

  it('a pending change is dropped, and the same email is refused', () => {
    const user = aUser().verified().withEmail('old@example.com').emailConfirmed().build();
    user.changeEmail('pending@example.com', NOW);
    user.changeEmailBySupport('new@example.com', 'notice-1', LATER);
    expect(user.props().pendingEmail).toBeNull();
    expect(ruleCode(() => user.changeEmailBySupport('new@example.com', 'notice-2', LATER))).toBe('EMAIL_UNCHANGED');
  });

  it('a reset link only goes to a confirmed email', () => {
    expect(ruleCode(() => aUser().verified().build().requestPasswordResetBySupport(LATER))).toBe('EMAIL_NOT_CONFIRMED');
    const user = aUser().verified().emailConfirmed().build();
    user.requestPasswordResetBySupport(LATER);
    expect(user.pullEvents()).toEqual([{ type: 'PasswordResetRequested', occurredAt: LATER, payload: { userId: user.id } }]);
  });
});

describe('Sernus warns and bans customers (13.3, GAP-19)', () => {
  it('a warning is kept with its reason and note, and the customer is told (the note never in the event)', () => {
    const user = aUser().verified().build();
    const warning = user.warn({ warningId: 'w1', reason: 'no_shows', note: 'Two no-shows', now: LATER });
    expect(warning).toEqual({ id: 'w1', userId: user.id, reason: 'no_shows', note: 'Two no-shows', at: LATER });
    expect(user.pullEvents()).toEqual([
      { type: 'CustomerWarned', occurredAt: LATER, payload: { userId: user.id, warningId: 'w1', reason: 'no_shows', hasNote: true } },
    ]);
  });

  it('a ban makes the account read-only; banning twice or a staff account is refused', () => {
    const user = aUser().verified().build();
    user.ban({ reason: 'abusive_behaviour', note: null, now: LATER });
    expect(user.props().ban).toEqual({ reason: 'abusive_behaviour', note: null, at: LATER });
    expect(user.isBanned).toBe(true);
    expect(user.pullEvents()).toEqual([
      { type: 'CustomerBanned', occurredAt: LATER, payload: { userId: user.id, reason: 'abusive_behaviour', hasNote: false } },
    ]);
    expect(ruleCode(() => user.ban({ reason: 'other', note: null, now: LATER }))).toBe('ALREADY_BANNED');
    const staff = aUser().withKind('staff').verified().build();
    expect(ruleCode(() => staff.ban({ reason: 'other', note: null, now: LATER }))).toBe('NOT_A_CUSTOMER');
    expect(ruleCode(() => staff.warn({ warningId: 'w2', reason: 'other', note: null, now: LATER }))).toBe('NOT_A_CUSTOMER');
  });

  it('unbanning lifts it; unbanning someone not banned is refused', () => {
    const user = aUser().verified().build();
    expect(ruleCode(() => user.unban(LATER))).toBe('NOT_BANNED');
    user.ban({ reason: 'paying_outside', note: 'Asked providers for cash outside', now: NOW });
    user.pullEvents();
    user.unban(LATER);
    expect(user.props().ban).toBeNull();
    expect(user.pullEvents()).toEqual([{ type: 'CustomerUnbanned', occurredAt: LATER, payload: { userId: user.id } }]);
  });
});
