import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError } from '../../../shared/domain/index.js';
import { MAX_WRONG_PASSWORDS, type User } from '../domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * The current password asked again before an account change (email, phone, password, delete). It
 * shares log in's count, so 5 wrong in a row pause both for 15 minutes: an unlocked phone can't be
 * used to guess the password here instead.
 */
@Injectable()
export class PasswordCheck {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async confirm(user: User, password: string): Promise<void> {
    const now = this.clock.now();
    // Counted before checking, like log in, so attempts sent at once are each counted.
    user.startLogInAttempt(now);
    await this.accounts.saveLogInAttempt(user);
    if (!(await this.passwords.verify(user.props().passwordHash, password))) {
      const answer = user.wrongPassword(now);
      if (answer instanceof RuleViolationError) throw answer;
      throw new RuleViolationError('WRONG_PASSWORD', 'The password is wrong', {
        attemptsLeft: MAX_WRONG_PASSWORDS - user.props().failedLogIns,
      });
    }
    user.logInSucceeded();
    await this.accounts.clearLogInAttempts(user.id);
  }
}
