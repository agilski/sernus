import { Inject, Injectable } from '@nestjs/common';
import type { AuthSession } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/index.js';
import { Session, type RefreshTokenProps } from '../domain/session.js';
import type { User } from '../domain/user.js';
import { ACCESS_TOKEN_SIGNER, type AccessTokenSigner } from './ports/access-token-signer.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { newSecretToken } from './secret-token.js';

/** A new refresh token for `session`, and its row (only the hash is kept). */
export const newRefreshToken = (sessionId: string, now: Date): { token: string; row: RefreshTokenProps } => {
  const { token, hash } = newSecretToken();
  return { token, row: { id: newId(), sessionId, tokenHash: hash, createdAt: now, usedAt: null } };
};

/** The pair a client gets: an access token for `session` and the given refresh token. */
export const toAuthSession = async (signer: AccessTokenSigner, session: Session, refreshToken: string): Promise<AuthSession> => {
  const { id, userId, kind, expiresAt } = session.props();
  const access = await signer.sign({ userId, kind, sessionId: id });
  return {
    userId,
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt.toISOString(),
    refreshToken,
    refreshTokenExpiresAt: expiresAt.toISOString(),
  };
};

/** Logs a device in: a new session with its first refresh token, and an access token. */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    @Inject(ACCESS_TOKEN_SIGNER) private readonly signer: AccessTokenSigner,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async start(user: User): Promise<AuthSession> {
    return (await this.startSession(user)).auth;
  }

  /** Like `start`, also giving the new session's id (the admin log records it). */
  async startSession(user: User): Promise<{ auth: AuthSession; sessionId: string }> {
    const now = this.clock.now();
    const session = Session.start({ id: newId(), userId: user.id, kind: user.props().kind, now });
    const refresh = newRefreshToken(session.id, now);
    await this.sessions.start(session, refresh.row);
    return { auth: await toAuthSession(this.signer, session, refresh.token), sessionId: session.id };
  }
}
