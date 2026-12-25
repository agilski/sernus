import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CurrentSession, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EMAIL_SENDER } from '../src/modules/identity/application/ports/email-sender.port.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeEmailSender, FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const PASSWORD = 'secret-pass';
const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Email confirmation and password reset (e2e, roadmap 1.4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sms = new FakeVerificationSender();
  const mail = new FakeEmailSender();
  const http = () => request(app.getHttpServer());

  /** Does what the worker does: runs `identity.send-email-link` for the user's outbox events not run yet. */
  const delivered = new Set<string>();
  const runWorker = async (userId: string) => {
    const handlers = app.get(OutboxHandlers);
    // Only this user's events: the local outbox keeps every earlier run's events (no worker in the e2e), and reading them all took seconds.
    const rows = await prisma.outboxEvent.findMany({ where: { payload: { path: ['userId'], equals: userId } }, orderBy: { id: 'asc' } });
    for (const row of rows) {
      const payload = row.payload as { userId?: string };
      const handler = handlers.get(row.type, 'identity.send-email-link');
      if (!handler || payload.userId !== userId || delivered.has(row.id)) continue;
      delivered.add(row.id);
      await handler({ eventId: row.id, type: row.type, payload, occurredAt: row.occurredAt.toISOString() });
    }
  };

  /** A verified customer, with the confirmation email the worker sent. */
  const customer = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const email = `e.${Date.now()}.${digits}@example.com`;
    const signUp = await http()
      .post('/auth/customer/sign-up')
      .send({ name: 'Siti', phone: `0813-${digits}`, email, password: PASSWORD, acceptTerms: true });
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const verified = VerifyPhoneResponse.parse(
      (await http().post('/auth/phone-verification/verify').send({ verificationToken, code: sms.lastCodeTo(`+62813${digits}`) })).body,
    );
    await runWorker(verified.userId);
    return { email, phone: `0813-${digits}`, session: verified };
  };
  const confirmed = async () => {
    const c = await customer();
    await http().post('/auth/email-confirmation/confirm').send({ token: mail.lastTokenTo(c.email, 'confirm_email') }).expect(200);
    return c;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(VERIFICATION_SENDER)
      .useValue(sms)
      .overrideProvider(EMAIL_SENDER)
      .useValue(mail)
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

  it('CA-14: the confirmation link arrives after sign-up; opening it confirms the email and clears the reminder', async () => {
    const { email, session } = await customer();
    const whoAmI = () => http().get('/auth/session').set('authorization', `Bearer ${session.accessToken}`);
    expect(CurrentSession.parse((await whoAmI()).body).emailConfirmed).toBe(false);

    const token = mail.lastTokenTo(email, 'confirm_email')!;
    const res = await http().post('/auth/email-confirmation/confirm').send({ token });
    expect(res.status).toBe(200);
    expect(CurrentSession.parse((await whoAmI()).body).emailConfirmed).toBe(true);
    const stored = await prisma.emailLink.findFirstOrThrow({ where: { userId: session.userId } });
    expect(stored.tokenHash).not.toBe(token);
  });

  it('a retried worker job doesn’t send the email twice', async () => {
    const { email, session } = await customer();
    delivered.clear();
    await runWorker(session.userId);
    expect(mail.sent.filter((m) => m.to === email)).toHaveLength(1);
  });

  it('resend needs a login, and the earlier link stops working', async () => {
    const { email, session } = await customer();
    expect((await http().post('/auth/email-confirmation/resend')).status).toBe(401);
    const first = mail.lastTokenTo(email, 'confirm_email')!;
    await prisma.emailLink.updateMany({ where: { userId: session.userId }, data: { sentAt: new Date(Date.now() - 2 * 60_000) } });
    await http().post('/auth/email-confirmation/resend').set('authorization', `Bearer ${session.accessToken}`).expect(202);
    await runWorker(session.userId);
    const second = mail.lastTokenTo(email, 'confirm_email')!;
    expect(second).not.toBe(first);
    expect(errorCode((await http().post('/auth/email-confirmation/confirm').send({ token: first })).body)).toBe('EMAIL_LINK_EXPIRED');
    expect((await http().post('/auth/email-confirmation/confirm').send({ token: second })).status).toBe(200);
  });

  it('resend right away is refused with when to try again', async () => {
    const { session } = await customer();
    const res = await http().post('/auth/email-confirmation/resend').set('authorization', `Bearer ${session.accessToken}`);
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('EMAIL_RESEND_TOO_SOON');
  });

  it('an email another customer confirmed first can’t be confirmed again (EMAIL_TAKEN)', async () => {
    const first = await confirmed();
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const signUp = await http()
      .post('/auth/customer/sign-up')
      .send({ name: 'Budi', phone: `0813-${digits}`, email: first.email, password: PASSWORD, acceptTerms: true });
    expect(signUp.status).toBe(201);
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const verified = VerifyPhoneResponse.parse(
      (await http().post('/auth/phone-verification/verify').send({ verificationToken, code: sms.lastCodeTo(`+62813${digits}`) })).body,
    );
    // Sign-up never refuses an email, so the second account still gets a confirmation link...
    const before = mail.sent.length;
    await runWorker(verified.userId);
    expect(mail.sent.length).toBe(before + 1);
    // ...but confirming it is refused: the first account confirmed it.
    const res = await http().post('/auth/email-confirmation/confirm').send({ token: mail.lastTokenTo(first.email, 'confirm_email') });
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('EMAIL_TAKEN');
  });

  it('CA-11: forgot password emails a link; the new password works and logs this device in; the old one and every other session don’t', async () => {
    const { email, phone, session } = await confirmed();
    expect((await http().post('/auth/customer/forgot-password').send({ email: email.toUpperCase() })).status).toBe(202);
    await runWorker(session.userId);
    const token = mail.lastTokenTo(email, 'reset_password')!;

    const reset = await http().post('/auth/reset-password').send({ token, password: 'brand-new-pass' }).expect(200);
    expect((await http().get('/auth/session').set('authorization', `Bearer ${reset.body.accessToken}`)).body).toMatchObject({ userId: session.userId, kind: 'customer' });
    expect(errorCode((await http().get('/auth/session').set('authorization', `Bearer ${session.accessToken}`)).body)).toBe('SESSION_ENDED');
    expect((await http().post('/auth/refresh').send({ refreshToken: session.refreshToken })).status).toBe(401);
    expect((await http().post('/auth/customer/log-in').send({ phone, password: PASSWORD })).status).toBe(401);
    expect((await http().post('/auth/customer/log-in').send({ phone, password: 'brand-new-pass' })).status).toBe(200);
  });

  it('a reset link says whose account it is, masked, without being used up', async () => {
    const { email, session } = await confirmed();
    await http().post('/auth/customer/forgot-password').send({ email }).expect(202);
    await runWorker(session.userId);
    const token = mail.lastTokenTo(email, 'reset_password')!;

    const preview = await http().post('/auth/reset-password/preview').send({ token }).expect(200);
    expect(preview.body).toEqual({ userId: session.userId, email: `${email[0]}***${email.slice(email.lastIndexOf('@'))}` });
    await http().post('/auth/reset-password').send({ token, password: 'brand-new-pass' }).expect(200);
    expect(errorCode((await http().post('/auth/reset-password/preview').send({ token })).body)).toBe('EMAIL_LINK_EXPIRED');
  });

  it('CA-12: a reset link works once', async () => {
    const { email, session } = await confirmed();
    await http().post('/auth/customer/forgot-password').send({ email }).expect(202);
    await runWorker(session.userId);
    const token = mail.lastTokenTo(email, 'reset_password')!;
    await http().post('/auth/reset-password').send({ token, password: 'brand-new-pass' }).expect(200);
    const again = await http().post('/auth/reset-password').send({ token, password: 'other-pass-123' });
    expect(again.status).toBe(401);
    expect(errorCode(again.body)).toBe('EMAIL_LINK_EXPIRED');
  });

  it('two resets with one link at the same moment: only one sets the password', async () => {
    const { email, session } = await confirmed();
    await http().post('/auth/customer/forgot-password').send({ email }).expect(202);
    await runWorker(session.userId);
    const token = mail.lastTokenTo(email, 'reset_password')!;
    const [a, b] = await Promise.all([
      http().post('/auth/reset-password').send({ token, password: 'password-aaa' }),
      http().post('/auth/reset-password').send({ token, password: 'password-bbb' }),
    ]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 401]);
  });

  it('forgot password answers the same for an unknown or unconfirmed email, and sends nothing', async () => {
    const { email } = await customer(); // not confirmed
    const before = mail.sent.filter((m) => m.purpose === 'reset_password').length;
    for (const target of [email, 'nobody-here@example.com']) {
      const res = await http().post('/auth/customer/forgot-password').send({ email: target });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({});
    }
    expect(mail.sent.filter((m) => m.purpose === 'reset_password').length).toBe(before);
  });
});
