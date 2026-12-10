import { Inject, Injectable } from '@nestjs/common';
import type { ConfirmEmailRequest, EmailConfirmed } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { linkFor } from './email-link-token.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/** The confirmation link was opened (CA-14). An email another account confirmed first → EMAIL_TAKEN. */
@Injectable()
export class ConfirmEmailUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ token }: ConfirmEmailRequest): Promise<EmailConfirmed> {
    const { link, newestId } = await linkFor(this.links, token, 'confirm_email');
    const user = await this.accounts.findById(link.props().userId);
    if (!user?.isActive) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
    const now = this.clock.now();
    link.use(now, newestId);
    user.confirmEmail(link.props().email, now);
    await this.links.useWith(user, link);
    return { emailConfirmedAt: now.toISOString() };
  }
}
