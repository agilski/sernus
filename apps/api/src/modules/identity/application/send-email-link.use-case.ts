import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/index.js';
import { EmailLink, type EmailLinkPurpose } from '../domain/email-link.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { EMAIL_SENDER, type EmailSender } from './ports/email-sender.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { newSecretToken } from './secret-token.js';

/** One email a minute and five an hour per account and purpose (decisions.md, 2026-12-10). */
export const EMAIL_LINK_MIN_GAP_MS = 60_000;
export const EMAIL_LINKS_PER_HOUR = 5;
const HOUR = 60 * 60_000;

export type SendEmailLinkResult = 'sent' | 'skipped';

/**
 * Worker side of an outbox event (UserRegistered, EmailConfirmationRequested,
 * PasswordResetRequested): makes the link's token here, so it is never stored or queued readable,
 * stores its hash and sends the email. Safe to run twice for one event. Over the send limits it
 * skips quietly, so forgot password never tells anyone whether an account exists.
 */
@Injectable()
export class SendEmailLinkUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(EMAIL_SENDER) private readonly sender: EmailSender,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: { eventId: string; userId: string; purpose: EmailLinkPurpose }): Promise<SendEmailLinkResult> {
    const { eventId, userId, purpose } = input;
    if (await this.links.sentForEvent(eventId)) return 'skipped';

    const user = await this.accounts.findById(userId);
    if (!user?.isActive) return 'skipped';
    const { email: accountEmail, emailConfirmedAt, name, locale, kind } = user.props();
    // Confirmation to the email waiting for it (a pending new one, else an unconfirmed one); resets
    // only to the confirmed email, even while a change waits.
    const email = purpose === 'confirm_email' ? user.emailToConfirm : emailConfirmedAt && accountEmail;
    if (!email) return 'skipped';

    const now = this.clock.now();
    const recent = await this.links.sentSince(userId, purpose, new Date(now.getTime() - HOUR));
    const tooSoon = recent.some((l) => now.getTime() - l.props().sentAt!.getTime() < EMAIL_LINK_MIN_GAP_MS);
    if (tooSoon || recent.length >= EMAIL_LINKS_PER_HOUR) return 'skipped';

    const { token, hash } = newSecretToken();
    const link = EmailLink.issue({ id: newId(), userId, purpose, email, tokenHash: hash, eventId, now });
    await this.links.create(link);
    await this.sender.send({ userId, to: email, name, locale, kind, purpose, token, expiresAt: link.props().expiresAt });
    link.markSent(this.clock.now());
    await this.links.markSent(link);
    return 'sent';
  }
}
