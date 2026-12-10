import { Injectable } from '@nestjs/common';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { UserKind } from '@sernus/contracts';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { AccessTokenClaims, AccessTokenSigner } from '../application/ports/access-token-signer.port.js';

const invalid = () => new UnauthorizedError('UNAUTHENTICATED', 'Log in');

/**
 * HS256 JWTs signed with JWT_ACCESS_SECRET, valid JWT_ACCESS_TTL (15m): `sub` user id, `kind`,
 * `sid` session id. `verify` accepts HS256 only, so neither `alg: none` nor another algorithm passes.
 */
@Injectable()
export class JwtAccessTokenSigner implements AccessTokenSigner {
  constructor(private readonly jwt: JwtService) {}

  async sign({ userId, kind, sessionId }: AccessTokenClaims) {
    const token = await this.jwt.signAsync({ kind, sid: sessionId }, { subject: userId });
    const { exp } = this.jwt.decode<{ exp: number }>(token);
    return { token, expiresAt: new Date(exp * 1000) };
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    let payload: { sub?: unknown; kind?: unknown; sid?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
    } catch (error) {
      if (error instanceof TokenExpiredError) throw new UnauthorizedError('ACCESS_TOKEN_EXPIRED', 'Refresh the session, then retry');
      throw invalid();
    }
    const kind = UserKind.safeParse(payload.kind);
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string' || !kind.success) throw invalid();
    return { userId: payload.sub, kind: kind.data, sessionId: payload.sid };
  }
}
