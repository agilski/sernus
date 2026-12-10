import { Inject, Injectable } from '@nestjs/common';
import type { DeleteAccountRequest } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/index.js';
import { activeUser } from './active-user.js';
import { PasswordCheck } from './password-check.js';
import { ACCOUNT_DELETION_CHECKS, type AccountDeletionChecks } from './ports/account-deletion-checks.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Delete the account (CA-18, CA-19, GAP-13): refused while a customer has a service going or a staff
 * account is still in a team; then the password. Personal data goes, the id stays for past bookings,
 * every session ends at once.
 */
@Injectable()
export class DeleteAccountUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    private readonly passwordCheck: PasswordCheck,
    @Inject(ACCOUNT_DELETION_CHECKS) private readonly checks: AccountDeletionChecks,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ userId, kind }: AuthUser, { password }: DeleteAccountRequest): Promise<void> {
    const user = await activeUser(this.accounts, userId);
    const reason = await this.checks.blockerFor({ userId, kind });
    if (reason) throw new RuleViolationError('ACCOUNT_DELETION_BLOCKED', 'The account cannot be deleted yet', { reason });
    await this.passwordCheck.confirm(user, password);
    user.delete(this.clock.now());
    await this.accounts.delete(user);
  }
}
