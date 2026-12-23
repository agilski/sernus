import { RuleViolationError } from '../../../shared/domain/index.js';
import type { EmailLinkPurpose } from '../domain/email-link.js';
import type { EmailLinkRepository } from './ports/email-link.repository.js';
import { EMAIL_LINK_MIN_GAP_MS, EMAIL_LINKS_PER_HOUR } from './send-email-link.use-case.js';

const HOUR = 60 * 60_000;

/**
 * Before asking for a link (resend, change email, Sernus support): refused with `retryAt` while the
 * send limits would make the worker skip it, so nobody waits for an email that won't come.
 */
export const assertCanSendLink = async (links: EmailLinkRepository, userId: string, purpose: EmailLinkPurpose, now: Date): Promise<void> => {
  const sent = (await links.sentSince(userId, purpose, new Date(now.getTime() - HOUR)))
    .map((l) => l.props().sentAt!.getTime())
    .sort((a, b) => a - b);
  const last = sent.at(-1);
  if (last !== undefined && now.getTime() - last < EMAIL_LINK_MIN_GAP_MS) {
    throw new RuleViolationError('EMAIL_RESEND_TOO_SOON', 'Wait a minute before asking again', {
      retryAt: new Date(last + EMAIL_LINK_MIN_GAP_MS).toISOString(),
    });
  }
  if (sent.length >= EMAIL_LINKS_PER_HOUR) {
    throw new RuleViolationError('EMAIL_SEND_LIMIT', 'Too many links in the last hour', {
      retryAt: new Date(sent[sent.length - EMAIL_LINKS_PER_HOUR]! + HOUR).toISOString(),
    });
  }
};

/** Before asking for a confirmation link. */
export const assertCanSendConfirmation = (links: EmailLinkRepository, userId: string, now: Date): Promise<void> =>
  assertCanSendLink(links, userId, 'confirm_email', now);
