import type { Locale } from '@sernus/contracts';
import type { EmailLinkPurpose } from '../../domain/email-link.js';

/**
 * Account email text per language. Only `en` ships at launch; a language without an entry falls
 * back to English, so adding `id` is a new entry here, no code change. Moves to packages/i18n with
 * the rest of the server-sent text (roadmap 14.1).
 */
export interface EmailLinkCopy {
  subject: string;
  greeting: (name: string) => string;
  body: string;
  action: string;
  validFor: string;
  ignore: string;
}

export const EMAIL_LINK_MESSAGES: Partial<Record<Locale, Record<EmailLinkPurpose, EmailLinkCopy>>> = {
  en: {
    confirm_email: {
      subject: 'Confirm your email for Sernus',
      greeting: (name) => `Hi ${name},`,
      body: 'Please confirm this email address for your Sernus account. We send your receipts and booking confirmations here.',
      action: 'Confirm your email',
      validFor: 'This link works for 7 days.',
      ignore: "If you didn't create a Sernus account, you can ignore this email.",
    },
    reset_password: {
      subject: 'Reset your Sernus password',
      greeting: (name) => `Hi ${name},`,
      body: 'We got a request to reset the password of your Sernus account.',
      action: 'Choose a new password',
      validFor: 'This link works for 30 minutes and only once. Setting a new password logs you out on every device.',
      ignore: "If you didn't ask for this, you can ignore this email: your password stays the same.",
    },
  },
};

export interface EmailChangeNoticeCopy {
  subject: string;
  greeting: (name: string) => string;
  body: string;
  help: string;
}

/** Sent to the old address after Sernus support moved the email (13.3). Same fallback as above. */
export const EMAIL_CHANGE_NOTICE_MESSAGES: Partial<Record<Locale, EmailChangeNoticeCopy>> = {
  en: {
    subject: 'Your Sernus email was changed',
    greeting: (name) => `Hi ${name},`,
    body: 'Sernus support changed the email of your Sernus account at your request. Receipts and password reset links now go to the new email.',
    help: "If you didn't ask for this, reply to this email or contact Sernus support right away.",
  },
};
