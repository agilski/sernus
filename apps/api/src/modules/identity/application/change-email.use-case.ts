import { Inject, Injectable } from '@nestjs/common';
import type { ChangeEmailRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { activeUser } from './active-user.js';
import { assertCanSendConfirmation } from './email-link-limits.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { PasswordCheck } from './password-check.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Change the email (decisions.md, 2026-12-10): needs the password, since the email is where reset
 * links go. A confirmed email stays in use until the new one's link is opened; the worker sends it.
 */
@Injectable()
export class ChangeEmailUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    private readonly passwordCheck: PasswordCheck,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(userId: string, { email, password }: ChangeEmailRequest): Promise<void> {
    const user = await activeUser(this.accounts, userId);
    await this.passwordCheck.confirm(user, password);
    const now = this.clock.now();
    // A link will go out unless this only cancels a pending change.
    if (email !== user.props().email) await assertCanSendConfirmation(this.links, userId, now);
    user.changeEmail(email, now);
    await this.accounts.saveProfile(user);
  }
}
