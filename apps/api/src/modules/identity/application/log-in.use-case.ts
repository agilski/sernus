import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthSession, LogInRequest, UserKind } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { SessionIssuer } from './session-issuer.js';

const invalidCredentials = () => new UnauthorizedError('INVALID_CREDENTIALS', 'Wrong phone number or password');

/**
 * Phone + password log in (CA-09, CA-10, PA-01, PA-02). An unknown phone, an unverified account
 * and a wrong password get the same answer, and an unknown phone still runs one password check,
 * so neither the answer nor its timing tells whether a phone has an account.
 */
@Injectable()
export class LogInUseCase {
  #dummyHash?: Promise<string>;

  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    private readonly sessions: SessionIssuer,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(kind: UserKind, { phone, password }: LogInRequest): Promise<AuthSession> {
    const user = await this.accounts.findByPhone(kind, phone);
    if (!user?.isActive) {
      await this.passwords.verify(await (this.#dummyHash ??= this.passwords.hash(randomUUID())), password);
      throw invalidCredentials();
    }

    // Count the attempt before checking the password: a request that loses the race gets 409
    // without its password being looked at, so no guess goes uncounted.
    const now = this.clock.now();
    user.startLogInAttempt(now);
    await this.accounts.saveLogInAttempt(user);
    if (!(await this.passwords.verify(user.props().passwordHash, password))) throw user.wrongPassword(now);

    user.logInSucceeded();
    await this.accounts.clearLogInAttempts(user.id);
    return this.sessions.start(user);
  }
}
