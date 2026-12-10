import type { UserKind, VerificationPurpose } from '@sernus/contracts';
import type { DomainEvent } from '../../../../shared/domain/index.js';
import type { User } from '../../domain/user.js';
import type { VerificationCode } from '../../domain/verification-code.js';

/** Users and their verification codes (identity schema). */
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
}

export const USER_ACCOUNT_REPOSITORY = Symbol('UserAccountRepository');
