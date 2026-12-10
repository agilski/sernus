import type { EmailLink, EmailLinkPurpose } from '../../domain/email-link.js';
import type { User } from '../../domain/user.js';

/** Emailed links (identity schema). Only token hashes are stored. */
export interface EmailLinkRepository {
  findByTokenHash(tokenHash: string): Promise<EmailLink | null>;
  /** The newest link of the purpose for the user, sent or not: the only one that works. */
  newest(userId: string, purpose: EmailLinkPurpose): Promise<EmailLink | null>;
  /** Links of the purpose whose email went out after `since`, for the send limits. */
  sentSince(userId: string, purpose: EmailLinkPurpose, since: Date): Promise<EmailLink[]>;
  /** Whether the event already got its email (a retried send skips it). */
  sentForEvent(eventId: string): Promise<boolean>;
  create(link: EmailLink): Promise<void>;
  markSent(link: EmailLink): Promise<void>;
  /**
   * Saves the used link and the user in one transaction, only if the link wasn't used meanwhile
   * (else UnauthorizedError EMAIL_LINK_EXPIRED). Confirming an email another account of the kind
   * confirmed first throws RuleViolationError EMAIL_TAKEN.
   */
  useWith(user: User, link: EmailLink): Promise<void>;
  /** Marks every unused link of the purpose used, so none sent so far works (after a password change). */
  expireUnused(userId: string, purpose: EmailLinkPurpose, now: Date): Promise<void>;
}

export const EMAIL_LINK_REPOSITORY = Symbol('EmailLinkRepository');
