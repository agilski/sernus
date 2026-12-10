import { Inject, Injectable } from '@nestjs/common';
import type { AuthSession, RefreshTokenRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { ACCESS_TOKEN_SIGNER, type AccessTokenSigner } from './ports/access-token-signer.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { hashSecretToken } from './secret-token.js';
import { newRefreshToken, toAuthSession } from './session-issuer.js';

/**
 * A new access token and a new refresh token for a refresh token, which is used up. A refresh
 * token presented twice ends its session (someone copied it). Clients must not refresh twice
 * at once: the second gets 409 and keeps the first one's tokens.
 */
@Injectable()
export class RefreshSessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(ACCESS_TOKEN_SIGNER) private readonly signer: AccessTokenSigner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ refreshToken }: RefreshTokenRequest): Promise<AuthSession> {
    const found = await this.sessions.findByRefreshToken(hashSecretToken(refreshToken));
    if (!found) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
    const { session, token } = found;

    const now = this.clock.now();
    let used;
    try {
      used = session.refresh(token, now);
    } catch (error) {
      await this.sessions.save(session);
      throw error;
    }
    const next = newRefreshToken(session.id, now);
    await this.sessions.rotate(session, used, next.row);
    return toAuthSession(this.signer, session, next.token);
  }
}
