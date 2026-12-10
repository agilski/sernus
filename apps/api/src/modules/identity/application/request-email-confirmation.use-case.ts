import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/index.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { EMAIL_LINK_MIN_GAP_MS, EMAIL_LINKS_PER_HOUR } from './send-email-link.use-case.js';

const HOUR = 60 * 60_000;

/** Resend the confirmation link (CA-14, Profile reminder): the worker sends it. */
@Injectable()
export class RequestEmailConfirmationUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: string): Promise<void> {
    const user = await this.accounts.findById(userId);
    if (!user?.isActive) throw new NotFoundError('Account not found');
    const now = this.clock.now();
    user.requestEmailConfirmation(now);

    const sent = (await this.links.sentSince(userId, 'confirm_email', new Date(now.getTime() - HOUR)))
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
    // Only the event: the account row isn't rewritten, so a log-in attempt counted meanwhile is kept.
    await this.accounts.appendEvents(user.pullEvents());
  }
}
