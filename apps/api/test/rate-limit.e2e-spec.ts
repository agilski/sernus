import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ApiError, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const DEFAULT_LIMIT = 120;

const newPhone = () => {
  const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  return { typed: `0813-${digits}`, e164: `+62813${digits}` };
};
const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Rate limits on every route (e2e)', () => {
  let app: INestApplication<App>;
  const sender = new FakeVerificationSender();
  const http = () => request(app.getHttpServer());

  /** A verified customer's access token. */
  const accessTokenOfNewCustomer = async () => {
    const phone = newPhone();
    const signUp = await http()
      .post('/auth/customer/sign-up')
      .send({ name: 'Siti', phone: phone.typed, email: `s.${Date.now()}.${Math.random()}@example.com`, password: 'secret-pass', acceptTerms: true });
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const verified = await http()
      .post('/auth/phone-verification/verify')
      .send({ verificationToken, code: sender.lastCodeTo(phone.e164) });
    return VerifyPhoneResponse.parse(verified.body).accessToken;
  };

  /** Sends `count` requests one after another and returns their statuses. */
  const statusesOf = async (count: number, send: () => request.Test) => {
    const statuses: number[] = [];
    for (let i = 0; i < count; i++) statuses.push((await send()).status);
    return statuses;
  };

  beforeAll(async () => {
    // The real guard: nothing overridden but the code sender.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('limits a logged-in route without its own limit to 120 a minute per user, and two users from one address count apart', async () => {
    const first = await accessTokenOfNewCustomer();
    const second = await accessTokenOfNewCustomer();
    const session = (token: string) => http().get('/auth/session').set('Authorization', `Bearer ${token}`);

    const statuses = await statusesOf(DEFAULT_LIMIT, () => session(first));
    expect(statuses.every((status) => status === 200)).toBe(true);

    const over = await session(first);
    expect(over.status).toBe(429);
    expect(errorCode(over.body)).toBe('RATE_LIMITED');

    // Same address, other account: its own budget.
    expect((await session(second)).status).toBe(200);
  });

  it('limits a public route by client IP', async () => {
    const statuses = await statusesOf(DEFAULT_LIMIT + 1, () => http().get('/health'));
    expect(statuses.slice(0, DEFAULT_LIMIT).every((status) => status === 200)).toBe(true);
    expect(statuses[DEFAULT_LIMIT]).toBe(429);
  });
});
