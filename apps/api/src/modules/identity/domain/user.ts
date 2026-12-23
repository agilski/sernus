import { normalizeIndonesianPhone, type CustomerSanctionReason, type Locale, type UserKind } from '@sernus/contracts';
import { AggregateRoot, ForbiddenError, RuleViolationError, UnauthorizedError } from '../../../shared/domain/index.js';
import type { CustomerBanned, CustomerUnbanned, CustomerWarned, EmailChangedBySupport, EmailConfirmationRequested, PasswordResetRequested, PhoneVerified, UserDeleted, UserRegistered } from './events.js';

/** 5 wrong passwords in a row pause log in for 15 minutes (decisions.md, 2026-12-10). */
export const MAX_WRONG_PASSWORDS = 5;
export const LOG_IN_LOCKOUT_MS = 15 * 60_000;

const invalidCredentials = () => new UnauthorizedError('INVALID_CREDENTIALS', 'Wrong phone number or password');
const logInLocked = (until: Date) =>
  new RuleViolationError('LOG_IN_LOCKED', 'Too many wrong passwords', { retryAt: until.toISOString() });

export interface UserProps {
  id: string;
  kind: UserKind;
  /** E.164, e.g. `+6281234567890`. Null only for a Sernus admin, who logs in by email. */
  phone: string | null;
  name: string;
  /** Lower-case. Confirmed by link later; it blocks nothing. */
  email: string;
  passwordHash: string;
  locale: Locale;
  termsAcceptedAt: Date;
  /** Null until the sign-up code is accepted: the account is active only after that. */
  phoneVerifiedAt: Date | null;
  emailConfirmedAt: Date | null;
  /**
   * A new email waiting for its link while the confirmed `email` stays in use (receipts, forgot
   * password), so a typo can't lock anyone out. Null when no change is waiting.
   */
  pendingEmail: string | null;
  /**
   * sha256 of the secret token handed to whoever started the current sign-up attempt. Verify
   * and resend need it, and a new attempt replaces it, so an attempt can only be finished by
   * the person who started it. Null once the phone is verified.
   */
  signUpTokenHash: string | null;
  /** Wrong passwords in a row; reset by a right one or once a lockout has passed. */
  failedLogIns: number;
  logInLockedUntil: Date | null;
  /** A Sernus ban (customers only, 13.3): the account is read-only. Null when not banned. */
  ban: CustomerBanState | null;
  createdAt: Date;
}

export interface CustomerBanState {
  reason: CustomerSanctionReason;
  /** Sernus's own words, shown on the customer's banner; never in a notification line. */
  note: string | null;
  at: Date;
}

/** A Sernus warning to a customer (13.3); kept for the account page and the customer's profile. */
export interface CustomerWarningRecord {
  id: string;
  userId: string;
  reason: CustomerSanctionReason;
  note: string | null;
  at: Date;
}

export interface SignUpDetails {
  name: string;
  email: string;
  passwordHash: string;
  locale: Locale;
  signUpTokenHash: string;
  now: Date;
}

/**
 * A customer or staff account (customer and staff accounts are separate, so one phone can
 * have both). Log in is phone + password; the phone is verified once with a code.
 */
export class User extends AggregateRoot {
  private constructor(
    private state: UserProps,
    /**
     * The wrong-password count the user was read with (0 for a new user). Saving a log-in
     * attempt checks the stored count still matches, so parallel guesses are each counted.
     */
    readonly loadedFailedLogIns = 0,
  ) {
    super();
  }

  static signUp(input: SignUpDetails & { id: string; kind: UserKind; phone: string }): User {
    if (normalizeIndonesianPhone(input.phone) !== input.phone) {
      throw new RuleViolationError('INVALID_PHONE', 'Phone must be an Indonesian mobile number in E.164');
    }
    return new User({
      id: input.id,
      kind: input.kind,
      phone: input.phone,
      name: input.name,
      email: input.email,
      passwordHash: input.passwordHash,
      locale: input.locale,
      termsAcceptedAt: input.now,
      phoneVerifiedAt: null,
      emailConfirmedAt: null,
      pendingEmail: null,
      signUpTokenHash: input.signUpTokenHash,
      failedLogIns: 0,
      logInLockedUntil: null,
      ban: null,
      createdAt: input.now,
    });
  }

  /**
   * A Sernus admin (made with the admin command, never by sign-up): logs in by email, so the email
   * counts as confirmed and there is no phone.
   */
  static createAdmin(input: { id: string; email: string; name: string; passwordHash: string; now: Date }): User {
    return new User({
      id: input.id,
      kind: 'admin',
      phone: null,
      name: input.name,
      email: input.email,
      passwordHash: input.passwordHash,
      locale: 'en',
      termsAcceptedAt: input.now,
      phoneVerifiedAt: null,
      emailConfirmedAt: input.now,
      pendingEmail: null,
      signUpTokenHash: null,
      failedLogIns: 0,
      logInLockedUntil: null,
      ban: null,
      createdAt: input.now,
    });
  }

  static restore(props: UserProps): User {
    return new User({ ...props }, props.failedLogIns);
  }

  get id(): string {
    return this.state.id;
  }

  /** Customers and staff once the phone is verified; a Sernus admin from the start. */
  get isActive(): boolean {
    return this.state.kind === 'admin' || this.state.phoneVerifiedAt !== null;
  }

  props(): UserProps {
    return { ...this.state };
  }

  /**
   * Signing up again with a phone whose account was never verified replaces its details:
   * nobody has proved they own the number yet, so nobody can hold it. The new attempt gets a
   * new token, so the earlier attempt can no longer verify the replaced details.
   */
  restartSignUp(details: SignUpDetails): void {
    if (this.isActive) {
      throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');
    }
    this.state = {
      ...this.state,
      name: details.name,
      email: details.email,
      passwordHash: details.passwordHash,
      locale: details.locale,
      termsAcceptedAt: details.now,
      signUpTokenHash: details.signUpTokenHash,
    };
  }

  /**
   * Counts a log-in attempt before its password is checked (save it first), so attempts sent at
   * once can't each see the same count. Throws LOG_IN_LOCKED while a lockout runs, even before a
   * right password. The 5th attempt sets the lockout; a right password then clears it.
   */
  startLogInAttempt(now: Date): void {
    const { logInLockedUntil } = this.state;
    if (logInLockedUntil && now < logInLockedUntil) throw logInLocked(logInLockedUntil);
    const failedLogIns = (logInLockedUntil ? 0 : this.state.failedLogIns) + 1;
    const lockedUntil = failedLogIns >= MAX_WRONG_PASSWORDS ? new Date(now.getTime() + LOG_IN_LOCKOUT_MS) : null;
    this.state = { ...this.state, failedLogIns, logInLockedUntil: lockedUntil };
  }

  /** The answer to a wrong password: LOG_IN_LOCKED if this attempt set the lockout. */
  wrongPassword(now: Date): UnauthorizedError | RuleViolationError {
    const { logInLockedUntil } = this.state;
    return logInLockedUntil && now < logInLockedUntil ? logInLocked(logInLockedUntil) : invalidCredentials();
  }

  logInSucceeded(): void {
    this.state = { ...this.state, failedLogIns: 0, logInLockedUntil: null };
  }

  /** The sign-up code was accepted: the account becomes active. */
  verifyPhone(now: Date): void {
    if (this.isActive) {
      throw new RuleViolationError('PHONE_ALREADY_VERIFIED', 'This phone is already verified');
    }
    this.state = { ...this.state, phoneVerifiedAt: now, signUpTokenHash: null };
    this.raise({ type: 'PhoneVerified', occurredAt: now, payload: { userId: this.id, purpose: 'sign_up' } } satisfies PhoneVerified);
    this.raise({
      type: 'UserRegistered',
      occurredAt: now,
      payload: { userId: this.id, kind: this.state.kind, locale: this.state.locale },
    } satisfies UserRegistered);
  }

  /** The email a confirmation link goes to: a pending new email, else an unconfirmed one; null when nothing waits. */
  get emailToConfirm(): string | null {
    const { pendingEmail, email, emailConfirmedAt } = this.state;
    return pendingEmail ?? (emailConfirmedAt ? null : email);
  }

  /** Asks for a new confirmation link (the worker sends it). */
  requestEmailConfirmation(now: Date): void {
    if (!this.emailToConfirm) {
      throw new RuleViolationError('EMAIL_ALREADY_CONFIRMED', 'This email is already confirmed');
    }
    this.raise({ type: 'EmailConfirmationRequested', occurredAt: now, payload: { userId: this.id } } satisfies EmailConfirmationRequested);
  }

  /**
   * The link sent to `email` was opened: a pending email becomes the account email. A link for an
   * email replaced since no longer counts.
   */
  confirmEmail(email: string, now: Date): void {
    if (email !== this.emailToConfirm) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'This link is for another email');
    this.state = { ...this.state, email, pendingEmail: null, emailConfirmedAt: now };
  }

  editProfile(changes: { name?: string; locale?: Locale }): void {
    this.state = { ...this.state, ...changes };
  }

  /**
   * A new (lower-case) email. An unconfirmed email is simply replaced; a confirmed one stays until
   * the new one is confirmed. Going back to the confirmed email cancels a pending change.
   */
  changeEmail(email: string, now: Date): void {
    const { emailConfirmedAt, email: current } = this.state;
    if (email === current) {
      this.state = { ...this.state, pendingEmail: null };
      return;
    }
    this.state = emailConfirmedAt ? { ...this.state, pendingEmail: email } : { ...this.state, email, pendingEmail: null };
    this.raise({ type: 'EmailConfirmationRequested', occurredAt: now, payload: { userId: this.id } } satisfies EmailConfirmationRequested);
  }

  /** The code sent to the new number was right. End the account's other sessions too. */
  /** A banned customer keeps their phone (13.3): changing it would free the number to sign up again. */
  assertMayChangePhone(): void {
    if (this.isBanned) throw new ForbiddenError('A suspended account can’t change its phone', 'CUSTOMER_BANNED');
  }

  changePhone(phone: string, now: Date): void {
    this.assertMayChangePhone();
    if (normalizeIndonesianPhone(phone) !== phone) {
      throw new RuleViolationError('INVALID_PHONE', 'Phone must be an Indonesian mobile number in E.164');
    }
    if (phone === this.state.phone) throw new RuleViolationError('PHONE_UNCHANGED', 'This is already your phone number');
    this.state = { ...this.state, phone };
    this.raise({ type: 'PhoneVerified', occurredAt: now, payload: { userId: this.id, purpose: 'change_phone' } } satisfies PhoneVerified);
  }

  /** A new password after the current one was checked. End the account's other sessions too. */
  changePassword(passwordHash: string): void {
    this.state = { ...this.state, passwordHash };
  }

  /**
   * The account is deleted: the repository removes its personal data and ends its sessions, keeping
   * the id so past bookings still point at it.
   */
  delete(now: Date): void {
    this.raise({ type: 'UserDeleted', occurredAt: now, payload: { userId: this.id, kind: this.state.kind } } satisfies UserDeleted);
  }

  /** Asks for a reset link to the confirmed email (the worker sends it). */
  requestPasswordReset(now: Date): void {
    this.raise({ type: 'PasswordResetRequested', occurredAt: now, payload: { userId: this.id } } satisfies PasswordResetRequested);
  }

  /** Sernus ends a log-in pause (13.3): only while one runs. */
  unlockLogIn(now: Date): void {
    const { logInLockedUntil } = this.state;
    if (!logInLockedUntil || now >= logInLockedUntil) throw new RuleViolationError('NOT_LOCKED', 'Log in is not paused');
    this.state = { ...this.state, failedLogIns: 0, logInLockedUntil: null };
  }

  /**
   * Sernus moves the email (13.3), for someone who lost the old one: it applies at once, unconfirmed,
   * and a confirmation link goes to it. Returns the old email if it was confirmed (a notice goes
   * there, `EmailChangedBySupport`), else null: an unconfirmed address may be a typo someone else owns.
   */
  changeEmailBySupport(email: string, noticeId: string, now: Date): string | null {
    const { email: current, emailConfirmedAt } = this.state;
    if (email === current) throw new RuleViolationError('EMAIL_UNCHANGED', 'This is already the account email');
    this.state = { ...this.state, email, emailConfirmedAt: null, pendingEmail: null };
    this.raise({ type: 'EmailConfirmationRequested', occurredAt: now, payload: { userId: this.id } } satisfies EmailConfirmationRequested);
    if (!emailConfirmedAt) return null;
    this.raise({ type: 'EmailChangedBySupport', occurredAt: now, payload: { userId: this.id, noticeId } } satisfies EmailChangedBySupport);
    return current;
  }

  /** Sernus sends a reset link (13.3): only to a confirmed email. */
  requestPasswordResetBySupport(now: Date): void {
    if (!this.state.emailConfirmedAt) throw new RuleViolationError('EMAIL_NOT_CONFIRMED', 'The email is not confirmed');
    this.requestPasswordReset(now);
  }

  get isBanned(): boolean {
    return this.state.ban !== null;
  }

  /** Sernus warns a customer (13.3): the warning is kept and the customer told (the note only in the app). */
  warn(input: { warningId: string; reason: CustomerSanctionReason; note: string | null; now: Date }): CustomerWarningRecord {
    this.assertCustomer();
    const { warningId, reason, note, now } = input;
    this.raise({
      type: 'CustomerWarned',
      occurredAt: now,
      payload: { userId: this.id, warningId, reason, hasNote: note !== null },
    } satisfies CustomerWarned);
    return { id: warningId, userId: this.id, reason, note, at: now };
  }

  /**
   * Sernus bans a customer (13.3, GAP-19): they can still log in, read, pay, review and report, but not
   * book, request quotes or chat. Booking cancels their unconfirmed work on `CustomerBanned`.
   */
  ban(input: { reason: CustomerSanctionReason; note: string | null; now: Date }): void {
    this.assertCustomer();
    if (this.state.ban) throw new RuleViolationError('ALREADY_BANNED', 'This customer is already banned');
    const { reason, note, now } = input;
    this.state = { ...this.state, ban: { reason, note, at: now } };
    this.raise({ type: 'CustomerBanned', occurredAt: now, payload: { userId: this.id, reason, hasNote: note !== null } } satisfies CustomerBanned);
  }

  unban(now: Date): void {
    if (!this.state.ban) throw new RuleViolationError('NOT_BANNED', 'This customer is not banned');
    this.state = { ...this.state, ban: null };
    this.raise({ type: 'CustomerUnbanned', occurredAt: now, payload: { userId: this.id } } satisfies CustomerUnbanned);
  }

  private assertCustomer(): void {
    if (this.state.kind !== 'customer') throw new RuleViolationError('NOT_A_CUSTOMER', 'Only customer accounts can be warned or banned');
  }

  /** A new password from a reset link; it also ends a log-in lockout. End the sessions too. */
  resetPassword(passwordHash: string): void {
    this.state = { ...this.state, passwordHash, failedLogIns: 0, logInLockedUntil: null };
  }
}
