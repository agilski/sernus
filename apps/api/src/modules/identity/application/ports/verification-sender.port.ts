import type { Locale, VerificationChannel, VerificationPurpose } from '@sernus/contracts';

export interface VerificationMessage {
  /** E.164 phone number. */
  to: string;
  code: string;
  channel: VerificationChannel;
  purpose: VerificationPurpose;
  /** The message is written in the recipient's language. */
  locale: Locale;
}

/**
 * Sends a code by WhatsApp or SMS. Resolves `true` when the provider accepted it, `false`
 * when that channel can't deliver (the caller then falls back to SMS). The provider is an open
 * decision (decisions.md); a fake adapter stands in until it is chosen.
 */
export interface VerificationSender {
  send(message: VerificationMessage): Promise<boolean>;
}

export const VERIFICATION_SENDER = Symbol('VerificationSender');
