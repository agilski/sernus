import type { UserKind, VerificationPurpose } from '@sernus/contracts';
import type { DomainEvent } from '../../../../shared/domain/index.js';
import type { User } from '../../domain/user.js';
import type { VerificationCode } from '../../domain/verification-code.js';

/**
 * Users and their verification codes (identity schema). Deleted accounts are never found: every
 * find skips them.
 */
export interface UserAccountRepository {
  findById(id: string): Promise<User | null>;
  /** The unverified user whose current sign-up attempt has this token hash. */
  findBySignUpToken(tokenHash: string): Promise<User | null>;
  findByPhone(kind: UserKind, phone: string): Promise<User | null>;
  /** The account of the kind that confirmed this (lower-case) email; at most one (users_confirmed_email_key). */
  findByConfirmedEmail(kind: UserKind, email: string): Promise<User | null>;
  latestCode(userId: string, purpose: VerificationPurpose): Promise<VerificationCode | null>;
  codesSince(userId: string, purpose: VerificationPurpose, since: Date): Promise<VerificationCode[]>;
  /**
   * Saves a started log-in attempt (count and lockout), only if the stored count is still the one
   * the user was read with (`loadedFailedLogIns`); otherwise throws ConflictError before any
   * password is checked, so attempts sent at once are each counted.
   */
  saveLogInAttempt(user: User): Promise<void>;
  /** After a right password: the count goes back to 0 and any lockout ends. */
  clearLogInAttempts(userId: string): Promise<void>;
  /**
   * Writes events to the outbox without touching the user row, for requests that change nothing
   * on the account (so they can't overwrite a log-in attempt counted meanwhile).
   */
  appendEvents(events: readonly DomainEvent[]): Promise<void>;
  /** Saves the user, the code and the user's pending events (to the outbox) in one transaction. */
  save(user: User, code?: VerificationCode): Promise<void>;
  /**
   * The profile changes of an active account (name, language, email, pending email) and its pending
   * events; never the log-in count, so a log-in attempt counted meanwhile isn't overwritten.
   */
  saveProfile(user: User): Promise<void>;
  /** Only the new password hash. */
  savePassword(user: User): Promise<void>;
  /** Only the code (a new code, or a guess counted), not the user. */
  saveCode(code: VerificationCode): Promise<void>;
  /**
   * The new phone, the used code and the events, in one transaction. An unverified sign-up holding
   * the number is removed (nobody proved they own it); an active account holding it → PHONE_TAKEN.
   */
  savePhoneChange(user: User, code: VerificationCode): Promise<void>;
  /**
   * Deletes the account: removes its personal data (name, phone, email, password, addresses, push
   * tokens, codes, links), ends every session and writes its events, in one transaction. The row
   * and id stay (`deleted_at`) so past bookings still point at it; the phone can sign up again.
   */
  delete(user: User): Promise<void>;
}

export const USER_ACCOUNT_REPOSITORY = Symbol('UserAccountRepository');
