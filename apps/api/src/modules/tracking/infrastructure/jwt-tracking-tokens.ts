import { createHmac } from 'node:crypto';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { TrackingClaims, TrackingTokens } from '../application/ports/tracking.ports.js';

/** How long a tracking token lasts; the app asks for a new one while still On the way. */
export const TRACKING_TOKEN_TTL_MS = 2 * 3_600_000;
const AUDIENCE = 'sernus-tracking';

const invalid = () => new UnauthorizedError('UNAUTHENTICATED', 'Not a valid tracking token');

/**
 * HS256 JWTs for posting one trip's points: `sub` the operator, `sid` the trip, `bid` the booking.
 * Signed with a key derived from JWT_ACCESS_SECRET (HMAC with a fixed label), so neither kind of
 * token passes as the other and no new secret is needed.
 */
export class JwtTrackingTokens implements TrackingTokens {
  readonly #jwt: JwtService;

  constructor(
    accessSecret: string,
    private readonly ttlMs = TRACKING_TOKEN_TTL_MS,
  ) {
    const key = createHmac('sha256', accessSecret).update('sernus-tracking-token-v1').digest('base64url');
    this.#jwt = new JwtService({ secret: key, signOptions: { algorithm: 'HS256', audience: AUDIENCE } });
  }

  async issue({ sessionId, bookingId, userId }: TrackingClaims) {
    const token = await this.#jwt.signAsync({ sid: sessionId, bid: bookingId }, { subject: userId, expiresIn: Math.round(this.ttlMs / 1000) });
    const { exp } = this.#jwt.decode<{ exp: number }>(token);
    return { token, expiresAt: new Date(exp * 1000) };
  }

  async verify(token: string): Promise<TrackingClaims> {
    let payload: { sub?: unknown; sid?: unknown; bid?: unknown };
    try {
      payload = await this.#jwt.verifyAsync(token, { algorithms: ['HS256'], audience: AUDIENCE });
    } catch (error) {
      if (error instanceof TokenExpiredError) throw new UnauthorizedError('TRACKING_TOKEN_EXPIRED', 'Ask for a new tracking token');
      throw invalid();
    }
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string' || typeof payload.bid !== 'string') throw invalid();
    return { sessionId: payload.sid, bookingId: payload.bid, userId: payload.sub };
  }
}
