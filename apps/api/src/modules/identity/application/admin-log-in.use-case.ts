import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AdminLogInRequest, AuthSession } from '@sernus/contracts';
import { ADMIN_AUDIT_LOG, type AdminAuditLog } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { RuleViolationError, UnauthorizedError } from '../../../shared/domain/index.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';
import { SessionIssuer } from './session-issuer.js';

const invalidCredentials = () => new UnauthorizedError('INVALID_CREDENTIALS', 'Wrong email or password');

/**
 * Sernus admin log in (SA-01): email + password, the apps' lockout (5 wrong → 15 minutes). Every
 * try at an admin account goes to the admin log (logged in, failed, while paused). An unknown email
 * gets the same answer after one password check and writes nothing, so it reveals nothing.
 */
@Injectable()
export class AdminLogInUseCase {
  #dummyHash?: Promise<string>;

  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    private readonly sessions: SessionIssuer,
    @Inject(ADMIN_AUDIT_LOG) private readonly audit: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ email, password }: AdminLogInRequest): Promise<AuthSession> {
    const admin = await this.accounts.findByConfirmedEmail('admin', email);
    if (!admin) {
      await this.passwords.verify(await (this.#dummyHash ??= this.passwords.hash(randomUUID())), password);
      throw invalidCredentials();
    }

    const now = this.clock.now();
    const record = (action: string, extra: { targetType?: string; targetId?: string } = {}) =>
      this.audit.record({ adminId: admin.id, action, ...extra, at: now });

    try {
      admin.startLogInAttempt(now);
    } catch (error) {
      if (error instanceof RuleViolationError) await record('admin.log_in_locked');
      throw error;
    }
    await this.accounts.saveLogInAttempt(admin);
    if (!(await this.passwords.verify(admin.props().passwordHash, password))) {
      await record('admin.log_in_failed');
      const answer = admin.wrongPassword(now);
      throw answer instanceof RuleViolationError ? answer : invalidCredentials();
    }

    admin.logInSucceeded();
    await this.accounts.clearLogInAttempts(admin.id);
    const { auth, sessionId } = await this.sessions.startSession(admin);
    await record('admin.logged_in', { targetType: 'session', targetId: sessionId });
    return auth;
  }
}
