import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError } from '../../../shared/domain/index.js';
import { assertCanSendConfirmation } from './email-link-limits.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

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

    await assertCanSendConfirmation(this.links, userId, now);
    // Only the event: the account row isn't rewritten, so a log-in attempt counted meanwhile is kept.
    await this.accounts.appendEvents(user.pullEvents());
  }
}
