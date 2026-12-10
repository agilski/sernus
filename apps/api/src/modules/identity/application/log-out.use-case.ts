import { Inject, Injectable } from '@nestjs/common';
import type { RefreshTokenRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { hashSecretToken } from './secret-token.js';

/** Log out (CA-20): ends this device's session. Quiet when the session is unknown or already ended. */
@Injectable()
export class LogOutUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ refreshToken }: RefreshTokenRequest): Promise<void> {
    const found = await this.sessions.findByRefreshToken(hashSecretToken(refreshToken));
    if (!found || found.session.props().endedAt) return;
    found.session.end('log_out', this.clock.now());
    await this.sessions.save(found.session);
  }
}

/**
 * Log out of all devices (a lost phone): ends every session of the account. Needs the device's
 * current refresh token; an old one counts as a copy and ends only its own session.
 */
@Injectable()
export class LogOutAllUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ refreshToken }: RefreshTokenRequest): Promise<void> {
    const found = await this.sessions.findByRefreshToken(hashSecretToken(refreshToken));
    if (!found) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
    const now = this.clock.now();
    try {
      found.session.assertHolds(found.token, now);
    } catch (error) {
      await this.sessions.save(found.session);
      throw error;
    }
    await this.sessions.endAllForUser(found.session.props().userId, 'log_out_all', now);
  }
}
