import { UnauthorizedError } from '../../../shared/domain/index.js';

export type EmailLinkPurpose = 'confirm_email' | 'reset_password';

/** Confirmation links last 7 days (they block nothing); reset links 30 minutes (product.md → Accounts). */
export const EMAIL_LINK_TTL_MS: Record<EmailLinkPurpose, number> = {
  confirm_email: 7 * 24 * 60 * 60_000,
  reset_password: 30 * 60_000,
};

export interface EmailLinkProps {
  id: string;
  userId: string;
  purpose: EmailLinkPurpose;
  /** The address it was sent to: a confirmation only counts for that address. */
  email: string;
  /** sha256 of the token in the link; the token itself is never stored. */
  tokenHash: string;
  /** The outbox event that asked for it, so a retried send isn't sent twice. */
  eventId: string;
  createdAt: Date;
  expiresAt: Date;
  sentAt: Date | null;
  usedAt: Date | null;
}

const expired = () => new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');

/** A single-use link emailed to confirm the email or reset the password. Only the newest of its purpose works. */
export class EmailLink {
  private constructor(private state: EmailLinkProps) {}

  static issue(input: Omit<EmailLinkProps, 'createdAt' | 'expiresAt' | 'sentAt' | 'usedAt'> & { now: Date }): EmailLink {
    const { now, ...rest } = input;
    return new EmailLink({
      ...rest,
      createdAt: now,
      expiresAt: new Date(now.getTime() + EMAIL_LINK_TTL_MS[input.purpose]),
      sentAt: null,
      usedAt: null,
    });
  }

  static restore(props: EmailLinkProps): EmailLink {
    return new EmailLink({ ...props });
  }

  get id(): string {
    return this.state.id;
  }

  props(): EmailLinkProps {
    return { ...this.state };
  }

  /**
   * Uses the link up. Throws EMAIL_LINK_EXPIRED when it was used, is past its time or isn't the
   * newest link of its purpose (`newestId`): asking again replaces the earlier link.
   */
  use(now: Date, newestId: string): void {
    this.checkUsable(now, newestId);
    this.state = { ...this.state, usedAt: now };
  }

  /** The same check as `use`, leaving the link unused (to show whose account a reset link is for). */
  checkUsable(now: Date, newestId: string): void {
    const { usedAt, expiresAt, id } = this.state;
    if (usedAt || now >= expiresAt || id !== newestId) throw expired();
  }

  markSent(now: Date): void {
    this.state = { ...this.state, sentAt: now };
  }
}
