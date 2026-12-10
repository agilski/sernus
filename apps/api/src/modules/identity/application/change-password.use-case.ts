import { Inject, Injectable } from '@nestjs/common';
import type { ChangePasswordRequest } from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { activeUser } from './active-user.js';
import { PasswordCheck } from './password-check.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/** Change the password (PA-04): the current one first; every other device is logged out. */
@Injectable()
export class ChangePasswordUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    private readonly passwordCheck: PasswordCheck,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ userId, sessionId }: AuthUser, { currentPassword, newPassword }: ChangePasswordRequest): Promise<void> {
    const user = await activeUser(this.accounts, userId);
    await this.passwordCheck.confirm(user, currentPassword);
    user.changePassword(await this.passwords.hash(newPassword));
    await this.accounts.savePassword(user);
    await this.sessions.endOthers(userId, sessionId, 'password_changed', this.clock.now());
  }
}
