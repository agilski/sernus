import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, AuthSession, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { hashSecretToken } from '../src/modules/identity/application/secret-token.js';
import { SESSION_REPOSITORY, type SessionRepository } from '../src/modules/identity/application/ports/session.repository.js';
import { newRefreshToken } from '../src/modules/identity/application/session-issuer.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const newPhone = () => {
  const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  return { typed: `0813-${digits}`, e164: `+62813${digits}` };
};

const PASSWORD = 'secret-pass';
const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Log in, refresh and log out (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sender = new FakeVerificationSender();
  const http = () => request(app.getHttpServer());

  /** A verified customer; returns the phone and the session verification gave. */
  const customer = async () => {
    const phone = newPhone();
    const signUp = await http()
      .post('/auth/customer/sign-up')
      .send({ name: 'Siti', phone: phone.typed, email: `s.${Date.now()}.${Math.random()}@example.com`, password: PASSWORD, acceptTerms: true });
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const verified = await http()
      .post('/auth/phone-verification/verify')
      .send({ verificationToken, code: sender.lastCodeTo(phone.e164) });
    return { phone, verified: VerifyPhoneResponse.parse(verified.body) };
  };
  const logIn = (phone: string, password = PASSWORD) => http().post('/auth/customer/log-in').send({ phone, password });
  const refresh = (refreshToken: string) => http().post('/auth/refresh').send({ refreshToken });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('verifying the phone logs the device in with a signed 15-minute access token', async () => {
    const { verified } = await customer();
    const claims = app.get(JwtService).verify<{ sub: string; kind: string; sid: string; exp: number; iat: number }>(verified.accessToken);
    expect(claims).toMatchObject({ sub: verified.userId, kind: 'customer' });
    expect(claims.exp - claims.iat).toBe(15 * 60);
  });

  it('CA-09: logs in with phone and password', async () => {
    const { phone, verified } = await customer();
    const res = await logIn(phone.typed);
    expect(res.status).toBe(200);
    expect(AuthSession.parse(res.body).userId).toBe(verified.userId);
  });

  it('a wrong password and an unknown phone get the same 401', async () => {
    const { phone } = await customer();
    for (const res of [await logIn(phone.typed, 'wrong-pass'), await logIn(newPhone().typed)]) {
      expect(res.status).toBe(401);
      expect(errorCode(res.body)).toBe('INVALID_CREDENTIALS');
    }
  });

  it('CA-10: attempts sent at once are each counted: only checked passwords answer 401, the rest 409', async () => {
    const { phone, verified } = await customer();
    // 4 at once stays under the lockout of 5, so every answer is a checked 401 or an unchecked 409.
    const responses = await Promise.all(Array.from({ length: 4 }, () => logIn(phone.typed, 'wrong-pass')));
    const checked = responses.filter((r) => r.status === 401);
    expect(responses.every((r) => [401, 409].includes(r.status))).toBe(true);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: verified.userId } });
    expect(user.failedLogIns).toBe(checked.length);
  });

  it('CA-10: 5 wrong passwords pause log in for 15 minutes, even for the right password', async () => {
    const { phone } = await customer();
    for (let i = 0; i < 4; i++) expect((await logIn(phone.typed, 'wrong-pass')).status).toBe(401);
    const fifth = await logIn(phone.typed, 'wrong-pass');
    expect(fifth.status).toBe(422);
    expect(ApiError.parse(fifth.body).error).toMatchObject({ code: 'LOG_IN_LOCKED', details: { retryAt: expect.any(String) } });
    expect(errorCode((await logIn(phone.typed)).body)).toBe('LOG_IN_LOCKED');
  });

  it('refresh swaps the token; using the old one again ends the session', async () => {
    const { verified } = await customer();
    const next = await refresh(verified.refreshToken);
    expect(next.status).toBe(200);
    const { refreshToken } = AuthSession.parse(next.body);

    const reused = await refresh(verified.refreshToken);
    expect(reused.status).toBe(401);
    expect(errorCode(reused.body)).toBe('SESSION_ENDED');
    expect((await refresh(refreshToken)).status).toBe(401);
  });

  it('two refreshes at once: one wins, the other gets 409 and the session lives on', async () => {
    const { verified } = await customer();
    const [a, b] = await Promise.all([refresh(verified.refreshToken), refresh(verified.refreshToken)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const winner = AuthSession.parse((a.status === 200 ? a : b).body);
    expect((await refresh(winner.refreshToken)).status).toBe(200);
  });

  it('CA-20: log out ends this device; log out of all devices ends the rest', async () => {
    const { phone, verified } = await customer();
    const other = AuthSession.parse((await logIn(phone.typed)).body);
    const third = AuthSession.parse((await logIn(phone.typed)).body);

    expect((await http().post('/auth/log-out').send({ refreshToken: verified.refreshToken })).status).toBe(204);
    expect((await refresh(verified.refreshToken)).status).toBe(401);
    expect((await refresh(other.refreshToken)).status).toBe(200);

    expect((await http().post('/auth/log-out-all').send({ refreshToken: third.refreshToken })).status).toBe(204);
    const sessions = await prisma.session.findMany({ where: { userId: verified.userId } });
    expect(sessions.every((s) => s.endedAt)).toBe(true);
  });

  it('a refresh that read the session before log out of all devices cannot bring it back', async () => {
    const { verified } = await customer();
    const sessions = app.get<SessionRepository>(SESSION_REPOSITORY);
    const stale = (await sessions.findByRefreshToken(hashSecretToken(verified.refreshToken)))!;
    await http().post('/auth/log-out-all').send({ refreshToken: verified.refreshToken }).expect(204);

    const now = new Date();
    const used = stale.session.refresh(stale.token, now);
    const next = newRefreshToken(stale.session.id, now);
    await expect(sessions.rotate(stale.session, used, next.row)).rejects.toMatchObject({ code: 'SESSION_ENDED' });
    await expect(sessions.save(stale.session)).resolves.toBeUndefined();

    const row = await prisma.session.findUniqueOrThrow({ where: { id: stale.session.id } });
    expect(row).toMatchObject({ endReason: 'log_out_all' });
    expect(row.endedAt).not.toBeNull();
    expect(await prisma.refreshToken.count({ where: { sessionId: row.id, usedAt: null } })).toBe(1);
  });

  describe('auth guard (roadmap 1.3)', () => {
    const whoAmI = (accessToken?: string) => {
      const req = http().get('/auth/session');
      return accessToken === undefined ? req : req.set('authorization', `Bearer ${accessToken}`);
    };

    it('lets a working access token through and names its account', async () => {
      const { verified } = await customer();
      const res = await whoAmI(verified.accessToken);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ userId: verified.userId, kind: 'customer', emailConfirmed: false });
    });

    it('refuses a request without a token, and one with a forged or expired token', async () => {
      const { verified } = await customer();
      expect(errorCode((await whoAmI()).body)).toBe('UNAUTHENTICATED');
      expect((await whoAmI('not-a-jwt')).status).toBe(401);

      const { sid } = app.get(JwtService).decode<{ sid: string }>(verified.accessToken);
      const forged = await new JwtService({ secret: 'someone-elses-secret-000000000000000000' }).signAsync(
        { kind: 'customer', sid },
        { subject: verified.userId, expiresIn: '15m' },
      );
      expect(errorCode((await whoAmI(forged)).body)).toBe('UNAUTHENTICATED');

      const expired = await app.get(JwtService).signAsync({ kind: 'customer', sid }, { subject: verified.userId, expiresIn: -1 });
      const res = await whoAmI(expired);
      expect(res.status).toBe(401);
      expect(errorCode(res.body)).toBe('ACCESS_TOKEN_EXPIRED');
    });

    it('log out takes effect at once: the access token stops working on the next request', async () => {
      const { verified } = await customer();
      expect((await whoAmI(verified.accessToken)).status).toBe(200);
      await http().post('/auth/log-out').send({ refreshToken: verified.refreshToken }).expect(204);
      const res = await whoAmI(verified.accessToken);
      expect(res.status).toBe(401);
      expect(errorCode(res.body)).toBe('SESSION_ENDED');
    });

    it('log out of all devices refuses every device at once (lost phone)', async () => {
      const { phone, verified } = await customer();
      const other = AuthSession.parse((await logIn(phone.typed)).body);
      await http().post('/auth/log-out-all').send({ refreshToken: other.refreshToken }).expect(204);
      expect(errorCode((await whoAmI(verified.accessToken)).body)).toBe('SESSION_ENDED');
      expect(errorCode((await whoAmI(other.accessToken)).body)).toBe('SESSION_ENDED');
    });

    it('a reused refresh token ends the session, and with it the newest access token', async () => {
      const { verified } = await customer();
      const next = AuthSession.parse((await refresh(verified.refreshToken)).body);
      expect((await refresh(verified.refreshToken)).status).toBe(401);
      expect(errorCode((await whoAmI(next.accessToken)).body)).toBe('SESSION_ENDED');
    });

    it('public routes still need no token', async () => {
      expect((await http().get('/health')).status).toBe(200);
      expect(errorCode((await logIn('0813-000000000', 'wrong')).body)).toBe('INVALID_CREDENTIALS');
    });
  });
});

