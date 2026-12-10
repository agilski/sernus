import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { ApiError, SignUpResponse, VerificationSent, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

/** A fresh Indonesian mobile number per test, as the customer types it and as stored. */
const newPhone = () => {
  const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  return { typed: `0812-${digits}`, e164: `+62812${digits}` };
};

const signUpBody = (phone: string, overrides: Record<string, unknown> = {}) => ({
  name: 'Siti Rahma',
  phone,
  email: `siti.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`,
  password: 'secret-pass',
  acceptTerms: true,
  ...overrides,
});

const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Customer sign-up and phone verification (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sender = new FakeVerificationSender();
  const http = () => request(app.getHttpServer());
  /** Signs up and returns the attempt's token. */
  const signUp = async (phone: string, overrides: Record<string, unknown> = {}) =>
    SignUpResponse.parse((await http().post('/auth/customer/sign-up').send(signUpBody(phone, overrides))).body)
      .verificationToken;
  const verify = (verificationToken: string, code: string | undefined) =>
    http().post('/auth/phone-verification/verify').send({ verificationToken, code });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sender)
      // The per-IP throttle has its own test below; every request here comes from one address.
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

  it('CA-03: signs up, sends a code by WhatsApp, and verifying it activates the account', async () => {
    const phone = newPhone();
    const signUp = await http().post('/auth/customer/sign-up').send(signUpBody(phone.typed));
    expect(signUp.status).toBe(201);
    const { verificationToken, verification } = SignUpResponse.parse(signUp.body);
    expect(verification.channel).toBe('whatsapp');

    const stored = await prisma.user.findUniqueOrThrow({ where: { kind_phone: { kind: 'customer', phone: phone.e164 } } });
    expect(stored).toMatchObject({ phoneVerifiedAt: null });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    // Only the token's hash is stored.
    expect(stored.signUpTokenHash).toBe(createHash('sha256').update(verificationToken).digest('hex'));

    const code = sender.lastCodeTo(phone.e164)!;
    const verified = await verify(verificationToken, code);
    expect(verified.status).toBe(200);
    const { userId } = VerifyPhoneResponse.parse(verified.body);
    expect(userId).toBe(stored.id);

    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['userId'], equals: userId } } });
    expect(events.map((e) => e.type).sort()).toEqual(['PhoneVerified', 'UserRegistered']);
  });

  it('CA-05: a wrong code says how many tries are left', async () => {
    const phone = newPhone();
    const token = await signUp(phone.typed);
    const wrongCode = sender.lastCodeTo(phone.e164) === '000000' ? '111111' : '000000';
    const wrong = await verify(token, wrongCode);
    expect(wrong.status).toBe(422);
    expect(ApiError.parse(wrong.body).error).toMatchObject({ code: 'VERIFICATION_CODE_INVALID', details: { attemptsLeft: 4 } });
  });

  it('CA-07: wrong codes sent at the same time are each counted (the 5-try limit cannot be raced)', async () => {
    const phone = newPhone();
    const token = await signUp(phone.typed);
    const right = sender.lastCodeTo(phone.e164)!;
    const wrong = Array.from({ length: 20 }, (_, i) => String(100000 + i)).filter((c) => c !== right);

    const responses = await Promise.all(wrong.map((code) => verify(token, code)));
    const invalid = responses.filter((r) => r.status === 422 && errorCode(r.body) === 'VERIFICATION_CODE_INVALID');
    const stored = await prisma.verificationCode.findFirstOrThrow({
      where: { user: { phone: phone.e164, kind: 'customer' } },
    });
    // Every "wrong code" answer was counted; the guesses that lost the race got 409, not a free try.
    expect(invalid.length).toBeLessThanOrEqual(stored.attempts);
    expect(stored.attempts).toBeLessThanOrEqual(5);
    expect(responses.every((r) => [409, 422].includes(r.status))).toBe(true);
  });

  it('CA-08: refuses a phone that already has an active customer account', async () => {
    const phone = newPhone();
    await verify(await signUp(phone.typed), sender.lastCodeTo(phone.e164));

    const again = await http().post('/auth/customer/sign-up').send(signUpBody(phone.typed));
    expect(again.status).toBe(422);
    expect(errorCode(again.body)).toBe('PHONE_TAKEN');
  });

  it('an unconfirmed email blocks nobody: two accounts may list it until one confirms it', async () => {
    const [first, second] = [newPhone(), newPhone()];
    const { email } = signUpBody(first.typed);
    for (const phone of [first, second]) {
      const token = await signUp(phone.typed, { email: phone === second ? email.toUpperCase() : email });
      expect((await verify(token, sender.lastCodeTo(phone.e164))).status).toBe(200);
    }

    // Once confirmed (roadmap 1.4), the email is reserved: the database refuses a second confirmation.
    const confirm = (phone: string) =>
      prisma.user.update({
        where: { kind_phone: { kind: 'customer', phone } },
        data: { emailConfirmedAt: new Date() },
      });
    await confirm(first.e164);
    await expect(confirm(second.e164)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('CA-04: Send by SMS, after the 60-second gap', async () => {
    const phone = newPhone();
    const verificationToken = await signUp(phone.typed);

    const tooSoon = await http().post('/auth/phone-verification/resend').send({ verificationToken, channel: 'sms' });
    expect(tooSoon.status).toBe(422);
    expect(errorCode(tooSoon.body)).toBe('VERIFICATION_RESEND_TOO_SOON');

    // Age the first code past the gap instead of waiting a minute.
    await prisma.verificationCode.updateMany({
      where: { user: { phone: phone.e164, kind: 'customer' } },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    const resend = await http().post('/auth/phone-verification/resend').send({ verificationToken, channel: 'sms' });
    expect(resend.status).toBe(200);
    expect(VerificationSent.parse(resend.body).channel).toBe('sms');
  });

  it('rejects a landline and a missing terms agreement as validation errors', async () => {
    const res = await http()
      .post('/auth/customer/sign-up')
      .send(signUpBody('021-555-0100', { acceptTerms: false }));
    expect(res.status).toBe(400);
    expect(ApiError.parse(res.body).error.issues?.map((i) => i.path).sort()).toEqual(['acceptTerms', 'phone']);
  });

  it('never sends the code or the account id back in the response', async () => {
    const phone = newPhone();
    const res = await http().post('/auth/customer/sign-up').send(signUpBody(phone.typed));
    expect(Object.keys(res.body).sort()).toEqual(['verification', 'verificationToken']);
    expect(JSON.stringify(res.body.verification)).not.toContain(sender.lastCodeTo(phone.e164)!);
  });

  it('a later sign-up for the same unverified phone voids the earlier token (no account pre-hijacking)', async () => {
    const phone = newPhone();
    const ownerToken = await signUp(phone.typed);
    // Age the code past the resend gap so a second sign-up can send one.
    await prisma.verificationCode.updateMany({
      where: { user: { phone: phone.e164, kind: 'customer' } },
      data: { createdAt: new Date(Date.now() - 61_000) },
    });
    await signUp(phone.typed, { password: 'not-the-owner' });

    const res = await verify(ownerToken, sender.lastCodeTo(phone.e164));
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('SIGN_UP_EXPIRED');
    const stored = await prisma.user.findUniqueOrThrow({ where: { kind_phone: { kind: 'customer', phone: phone.e164 } } });
    expect(stored.phoneVerifiedAt).toBeNull();
  });
});

describe('Code-sending throttle (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(new FakeVerificationSender())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows 5 sign-ups a minute from one address, then answers 429 RATE_LIMITED', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app.getHttpServer()).post('/auth/customer/sign-up').send(signUpBody(newPhone().typed));
      statuses.push(res.status);
      if (res.status === 429) expect(errorCode(res.body)).toBe('RATE_LIMITED');
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });
});
