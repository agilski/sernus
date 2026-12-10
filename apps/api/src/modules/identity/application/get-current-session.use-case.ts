import { Inject, Injectable } from '@nestjs/common';
import type { CurrentSession } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/** `GET /auth/session`: who is logged in, and whether Profile should remind them to confirm the email. */
@Injectable()
export class GetCurrentSessionUseCase {
  constructor(@Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository) {}

  async execute({ userId, kind }: AuthUser): Promise<CurrentSession> {
    const user = await this.accounts.findById(userId);
    if (!user) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
    return { userId, kind, emailConfirmed: user.props().emailConfirmedAt !== null };
  }
}
