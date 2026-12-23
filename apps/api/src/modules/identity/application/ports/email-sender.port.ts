import type { Locale, UserKind } from '@sernus/contracts';
import type { EmailLinkPurpose } from '../../domain/email-link.js';

/** One email with a link. The adapter renders it in `locale` and builds the link for the app of `kind`. */
export interface EmailLinkMessage {
  /** For logs only (ids, never the address or token). */
  userId: string;
  to: string;
  name: string;
  locale: Locale;
  kind: UserKind;
  purpose: EmailLinkPurpose;
  /** The secret the link carries; never logged or stored. */
  token: string;
  expiresAt: Date;
}

/** Tells an old address that Sernus support moved the account's email (13.3); no link. */
export interface EmailChangeNoticeMessage {
  /** For logs only. */
  userId: string;
  to: string;
  name: string;
  locale: Locale;
  kind: UserKind;
}

/** Sends account emails. Provider not chosen yet (decisions.md → Open decisions): logging stand-in. */
export interface EmailSender {
  /** Throws when the provider refuses it, so the job retries. */
  send(message: EmailLinkMessage): Promise<void>;
  /** Throws when the provider refuses it, so the job retries. */
  sendNotice(message: EmailChangeNoticeMessage): Promise<void>;
}

export const EMAIL_SENDER = Symbol('EmailSender');
