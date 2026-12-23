import type { UserKind, VerificationPurpose } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../../shared/application/admin-audit.port.js';
import type { DomainEvent } from '../../../../shared/domain/index.js';
import type { CustomerWarningRecord, User } from '../../domain/user.js';
import type { VerificationCode } from '../../domain/verification-code.js';

/** How Sernus looks an account up (13.3): an E.164 phone, an exact lower-case email (or one waiting), or part of a name. */
export type SupportSearch = { phone: string } | { email: string } | { name: string };

/** An account's email fields as they were read, for a write that must not overwrite a change made since. */
export interface SeenEmail {
  email: string;
  emailConfirmedAt: Date | null;
  pendingEmail: string | null;
}

/** The old confirmed email to tell after Sernus moved it (13.3); kept only until the notice is sent. */
export interface EmailChangeNotice {
  id: string;
  userId: string;
  oldEmail: string;
  createdAt: Date;
}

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
  /** Active customer and staff accounts (never admins, unverified sign-ups or deleted ones), newest first. */
  searchForSupport(search: SupportSearch, limit: number): Promise<User[]>;
  latestCode(userId: string, purpose: VerificationPurpose): Promise<VerificationCode | null>;
  codesSince(userId: string, purpose: VerificationPurpose, since: Date): Promise<VerificationCode[]>;
  /**
   * Saves a started log-in attempt (count and lockout), only if the stored count is still the one
   * the user was read with (`loadedFailedLogIns`); otherwise throws ConflictError before any
   * password is checked, so attempts sent at once are each counted.
   */
  saveLogInAttempt(user: User): Promise<void>;
  /** After a right password: the count goes back to 0 and any lockout ends. */
  clearLogInAttempts(userId: string, audit?: readonly AdminAuditRecord[]): Promise<void>;
  /**
   * Writes events to the outbox without touching the user row, for requests that change nothing
   * on the account (so they can't overwrite a log-in attempt counted meanwhile).
   */
  appendEvents(events: readonly DomainEvent[], audit?: readonly AdminAuditRecord[]): Promise<void>;
  /** Saves the user, the code and the user's pending events (to the outbox) in one transaction. */
  save(user: User, code?: VerificationCode): Promise<void>;
  /**
   * The profile changes of an active account (name, language, email, pending email) and its pending
   * events; never the log-in count, so a log-in attempt counted meanwhile isn't overwritten.
   */
  saveProfile(user: User): Promise<void>;
  /**
   * Sernus moved the email (13.3): the email, its confirmation and any pending change, the notice
   * for the old address, the events and the admin log entry, in one transaction. Written only while
   * the account isn't deleted and its email fields are still `seen` (as Sernus read them), else
   * ConflictError and nothing is written.
   */
  saveSupportEmailChange(user: User, seen: SeenEmail, notice: EmailChangeNotice | null, audit: readonly AdminAuditRecord[]): Promise<void>;
  /**
   * A ban set or lifted (13.3), its events and the admin log entry, in one transaction. Written only
   * while the ban is still the one Sernus read (`seenBannedAt`, null: none) on an account not deleted;
   * otherwise ConflictError and nothing is written.
   */
  saveBan(user: User, seenBannedAt: Date | null, audit: readonly AdminAuditRecord[]): Promise<void>;
  /** A new warning (13.3), its events and the admin log entry, in one transaction. */
  saveWarning(user: User, warning: CustomerWarningRecord, adminId: string | null, audit: readonly AdminAuditRecord[]): Promise<void>;
  /** The customer's warnings, newest first. */
  warningsOf(userId: string, limit: number): Promise<CustomerWarningRecord[]>;
  /** Only the new password hash. */
  savePassword(user: User): Promise<void>;
  /** Only the code (a new code, or a guess counted), not the user. */
  saveCode(code: VerificationCode): Promise<void>;
  /**
   * The new phone, the used code and the events, in one transaction. An unverified sign-up holding
   * the number is removed (nobody proved they own it); an active account holding it → PHONE_TAKEN.
   */
  /** The new phone, only while the account isn't banned (a ban landing meanwhile wins: ForbiddenError `CUSTOMER_BANNED`). */
  savePhoneChange(user: User, code: VerificationCode): Promise<void>;
  /**
   * Deletes the account: removes its personal data (name, phone, email, password, addresses, push
   * tokens, codes, links, email change notices, warnings, the ban), ends every session and writes its events, in one transaction. The row
   * and id stay (`deleted_at`) so past bookings still point at it; the phone can sign up again.
   */
  /** `unlessBanned` (deleting it yourself, 13.3): a ban landing meanwhile wins, `ACCOUNT_DELETION_BLOCKED` and nothing is written. */
  delete(user: User, audit?: readonly AdminAuditRecord[], options?: { unlessBanned?: boolean }): Promise<void>;
}

export const USER_ACCOUNT_REPOSITORY = Symbol('UserAccountRepository');
