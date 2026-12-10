import { JwtService } from '@nestjs/jwt';
import { DomainError } from '../../../shared/domain/errors.js';
import { JwtAccessTokenSigner } from './jwt-access-token-signer.js';

const SECRET = 'test-secret-that-is-long-enough-for-hs256-000000';
const USER = '0193b6f2-7c1e-7000-8000-000000000001';
const SESSION = '0193b6f2-7c1e-7000-8000-0000000000aa';

const jwt = new JwtService({ secret: SECRET, signOptions: { algorithm: 'HS256', expiresIn: '15m' } });
const signer = new JwtAccessTokenSigner(jwt);

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DomainError) return error.code;
    throw error;
  }
  throw new Error('expected a domain error');
};

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('JwtAccessTokenSigner', () => {
  it('reads back what it signed', async () => {
    const { token } = await signer.sign({ userId: USER, kind: 'staff', sessionId: SESSION });
    await expect(signer.verify(token)).resolves.toEqual({ userId: USER, kind: 'staff', sessionId: SESSION });
  });

  it('asks for a refresh when the token has expired', async () => {
    const token = await jwt.signAsync({ kind: 'customer', sid: SESSION }, { subject: USER, expiresIn: -10 });
    expect(await codeOf(signer.verify(token))).toBe('ACCESS_TOKEN_EXPIRED');
  });

  it('refuses a token signed with another secret', async () => {
    const other = new JwtService({ secret: 'another-secret-that-is-long-enough-0000000000' });
    const token = await other.signAsync({ kind: 'customer', sid: SESSION }, { subject: USER, expiresIn: '15m' });
    expect(await codeOf(signer.verify(token))).toBe('UNAUTHENTICATED');
  });

  it('refuses an unsigned token (alg none)', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: USER, kind: 'customer', sid: SESSION, exp: now + 600 })}.`;
    expect(await codeOf(signer.verify(token))).toBe('UNAUTHENTICATED');
  });

  it('refuses a token signed with the right secret but another algorithm', async () => {
    const token = await jwt.signAsync({ kind: 'customer', sid: SESSION }, { subject: USER, algorithm: 'HS512' });
    expect(await codeOf(signer.verify(token))).toBe('UNAUTHENTICATED');
  });

  it('refuses a signed token without the claims it needs', async () => {
    const noSession = await jwt.signAsync({ kind: 'customer' }, { subject: USER });
    const badKind = await jwt.signAsync({ kind: 'superuser', sid: SESSION }, { subject: USER });
    const noSubject = await jwt.signAsync({ kind: 'customer', sid: SESSION });
    for (const token of [noSession, badKind, noSubject]) expect(await codeOf(signer.verify(token))).toBe('UNAUTHENTICATED');
  });

  it('refuses garbage', async () => {
    expect(await codeOf(signer.verify('not-a-jwt'))).toBe('UNAUTHENTICATED');
  });
});
