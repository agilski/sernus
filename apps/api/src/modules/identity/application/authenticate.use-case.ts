import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { ACCESS_TOKEN_SIGNER, type AccessTokenSigner } from './ports/access-token-signer.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';

/**
 * Checks an access token on every request (roadmap 1.3): the signature and 15 minutes, then its
 * session, so log out, log out of all devices and a copied refresh token take effect at once
 * (decisions.md, 2026-12-10). One primary-key read per request.
 */
@Injectable()
export class AuthenticateUseCase {
  constructor(
    @Inject(ACCESS_TOKEN_SIGNER) private readonly signer: AccessTokenSigner,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(accessToken: string): Promise<AuthUser> {
    const claims = await this.signer.verify(accessToken);
    const session = await this.sessions.findById(claims.sessionId);
    if (!session) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
    // A token naming someone else's session was never issued by us as such: refuse it outright.
    if (session.userId !== claims.userId || session.kind !== claims.kind) throw new UnauthorizedError('UNAUTHENTICATED', 'Log in');
    session.assertActive(this.clock.now());
    return { userId: session.userId, kind: session.kind, sessionId: session.id };
  }
}
