import { JwtService } from '@nestjs/jwt';
import { JwtAccessTokenSigner } from '../../identity/infrastructure/jwt-access-token-signer.js';
import { DomainError } from '../../../shared/domain/errors.js';
import { JwtTrackingTokens, TRACKING_TOKEN_TTL_MS } from './jwt-tracking-tokens.js';

const SECRET = 'test-secret-that-is-long-enough-for-hs256-000000';
const claims = {
  sessionId: '0193b6f2-7c1e-7000-8000-0000000000aa',
  bookingId: '0193b6f2-7c1e-7000-8000-0000000000bb',
  userId: '0193b6f2-7c1e-7000-8000-000000000001',
};

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  throw new Error('expected a domain error');
};

describe('JwtTrackingTokens', () => {
  const tokens = new JwtTrackingTokens(SECRET);

  it('reads back what it issued, valid 2 hours', async () => {
    const before = Date.now();
    const { token, expiresAt } = await tokens.issue(claims);
    await expect(tokens.verify(token)).resolves.toEqual(claims);
    expect(TRACKING_TOKEN_TTL_MS).toBe(2 * 3_600_000);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000 + TRACKING_TOKEN_TTL_MS);
    expect(expiresAt.getTime()).toBeLessThanOrEqual(before + TRACKING_TOKEN_TTL_MS + 1000);
  });

  it('is not an access token, and an access token is not a tracking token', async () => {
    const access = new JwtAccessTokenSigner(new JwtService({ secret: SECRET, signOptions: { algorithm: 'HS256', expiresIn: '15m' } }));
    const { token: tracking } = await tokens.issue(claims);
    expect(await codeOf(access.verify(tracking))).toBe('UNAUTHENTICATED');
    const { token: login } = await access.sign({ userId: claims.userId, kind: 'staff', sessionId: claims.sessionId });
    expect(await codeOf(tokens.verify(login))).toBe('UNAUTHENTICATED');
  });

  it('refuses an expired token or one from another secret', async () => {
    const old = new JwtTrackingTokens(SECRET, -10_000);
    expect(await codeOf(tokens.verify((await old.issue(claims)).token))).toBe('TRACKING_TOKEN_EXPIRED');
    const other = new JwtTrackingTokens('another-secret-that-is-long-enough-0000000000');
    expect(await codeOf(tokens.verify((await other.issue(claims)).token))).toBe('UNAUTHENTICATED');
    expect(await codeOf(tokens.verify('nonsense'))).toBe('UNAUTHENTICATED');
  });
});
