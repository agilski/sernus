import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, AuthSession, Profile, SavedAddress, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { EMAIL_SENDER } from '../src/modules/identity/application/ports/email-sender.port.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeEmailSender, FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const PASSWORD = 'secret-pass';
const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const newDigits = () => String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
const home = { label: 'Home', address: 'Jl. Melati 5, Bekasi', lat: -6.2383, lng: 106.9756 };

describe('Profile (e2e, roadmap 1.5)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sms = new FakeVerificationSender();
  const mail = new FakeEmailSender();
  const http = () => request(app.getHttpServer());
  const as = (token: string) => ({
    get: (url: string) => http().get(url).set('authorization', `Bearer ${token}`),
    post: (url: string, body?: object) => http().post(url).set('authorization', `Bearer ${token}`).send(body),
    patch: (url: string, body: object) => http().patch(url).set('authorization', `Bearer ${token}`).send(body),
    put: (url: string, body: object) => http().put(url).set('authorization', `Bearer ${token}`).send(body),
    delete: (url: string) => http().delete(url).set('authorization', `Bearer ${token}`),
  });

  /** Runs `identity.send-email-link` for the user's outbox events not run yet (what the worker does). */
  const delivered = new Set<string>();
  const runWorker = async (userId: string) => {
    const handlers = app.get(OutboxHandlers);
    for (const row of await prisma.outboxEvent.findMany({ where: { payload: { path: ['userId'], equals: userId } }, orderBy: { id: 'asc' } })) {
      const payload = row.payload as { userId?: string };
      const handler = handlers.get(row.type, 'identity.send-email-link');
      if (!handler || payload.userId !== userId || delivered.has(row.id)) continue;
      delivered.add(row.id);
      await handler({ eventId: row.id, type: row.type, payload, occurredAt: row.occurredAt.toISOString() });
    }
  };

  /** A verified customer logged in on two devices (`here` and `other`). */
  const customer = async () => {
    const digits = newDigits();
    const phone = `0813-${digits}`;
    const email = `p.${Date.now()}.${digits}@example.com`;
    const signUp = await http().post('/auth/customer/sign-up').send({ name: 'Siti', phone, email, password: PASSWORD, acceptTerms: true });
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const here = VerifyPhoneResponse.parse(
      (await http().post('/auth/phone-verification/verify').send({ verificationToken, code: sms.lastCodeTo(`+62813${digits}`) })).body,
    );
    const other = AuthSession.parse((await http().post('/auth/customer/log-in').send({ phone, password: PASSWORD })).body);
    return { userId: here.userId, phone, e164: `+62813${digits}`, email, me: as(here.accessToken), other: as(other.accessToken) };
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

  it('PA-04: shows the account and saves the name and language', async () => {
    const c = await customer();
    expect(Profile.parse((await c.me.get('/user')).body)).toMatchObject({ name: 'Siti', phone: c.e164, email: c.email, emailConfirmed: false, locale: 'en' });
    const res = await c.me.patch('/user', { name: 'Siti Rahma', locale: 'id' });
    expect(res.status).toBe(200);
    expect(Profile.parse(res.body)).toMatchObject({ name: 'Siti Rahma', locale: 'id' });
    expect((await c.me.patch('/user', {})).status).toBe(400);
  });

  it('change email: the confirmed email stays until the new one is confirmed', async () => {
    const c = await customer();
    await runWorker(c.userId);
    await http().post('/auth/email-confirmation/confirm').send({ token: mail.lastTokenTo(c.email, 'confirm_email') }).expect(200);
    // The one-a-minute limit counts the sign-up link: move it back.
    await prisma.emailLink.updateMany({ where: { userId: c.userId }, data: { sentAt: new Date(Date.now() - 2 * 60_000) } });

    const next = `n.${c.email}`;
    expect(errorCode((await c.me.post('/user/email', { email: next, password: 'wrong-pass' })).body)).toBe('WRONG_PASSWORD');
    await c.me.post('/user/email', { email: next, password: PASSWORD }).expect(202);
    expect(Profile.parse((await c.me.get('/user')).body)).toMatchObject({ email: c.email, emailConfirmed: true, pendingEmail: next });

    await runWorker(c.userId);
    await http().post('/auth/email-confirmation/confirm').send({ token: mail.lastTokenTo(next, 'confirm_email') }).expect(200);
    expect(Profile.parse((await c.me.get('/user')).body)).toMatchObject({ email: next, emailConfirmed: true, pendingEmail: null });
  });

  it('change password: other devices are logged out, this one stays, and the new password logs in', async () => {
    const c = await customer();
    await c.me.post('/user/password', { currentPassword: PASSWORD, newPassword: 'brand-new-pass' }).expect(204);
    expect((await c.me.get('/user')).status).toBe(200);
    const other = await c.other.get('/user');
    expect(other.status).toBe(401);
    expect(errorCode(other.body)).toBe('SESSION_ENDED');
    expect((await http().post('/auth/customer/log-in').send({ phone: c.phone, password: PASSWORD })).status).toBe(401);
    expect((await http().post('/auth/customer/log-in').send({ phone: c.phone, password: 'brand-new-pass' })).status).toBe(200);
  });

  it('a reset link sent before a password change no longer works', async () => {
    const c = await customer();
    await runWorker(c.userId);
    await http().post('/auth/email-confirmation/confirm').send({ token: mail.lastTokenTo(c.email, 'confirm_email') }).expect(200);
    await http().post('/auth/customer/forgot-password').send({ email: c.email }).expect(202);
    await runWorker(c.userId);
    const token = mail.lastTokenTo(c.email, 'reset_password')!;

    await c.me.post('/user/password', { currentPassword: PASSWORD, newPassword: 'brand-new-pass' }).expect(204);
    const res = await http().post('/auth/reset-password').send({ token, password: 'taken-over-pass' });
    expect(res.status).toBe(401);
    expect(errorCode(res.body)).toBe('EMAIL_LINK_EXPIRED');
  });

  it('CA-15: change phone with a code to the new number; log in uses the new number', async () => {
    const c = await customer();
    const digits = newDigits();
    await c.me.post('/user/phone', { phone: `0813-${digits}`, password: PASSWORD }).expect(200);
    const code = sms.lastCodeTo(`+62813${digits}`)!;
    expect(errorCode((await c.me.post('/user/phone/verify', { code: code === '000000' ? '111111' : '000000' })).body)).toBe('VERIFICATION_CODE_INVALID');

    const res = await c.me.post('/user/phone/verify', { code });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ phone: `+62813${digits}` });
    expect((await c.other.get('/user')).status).toBe(401);
    expect((await http().post('/auth/customer/log-in').send({ phone: c.phone, password: PASSWORD })).status).toBe(401);
    expect((await http().post('/auth/customer/log-in').send({ phone: `0813-${digits}`, password: PASSWORD })).status).toBe(200);
  });

  it('change phone: a number another customer uses is refused without sending a code', async () => {
    const [c, taken] = [await customer(), await customer()];
    const before = sms.sent.length;
    const res = await c.me.post('/user/phone', { phone: taken.phone, password: PASSWORD });
    expect(res.status).toBe(422);
    expect(errorCode(res.body)).toBe('PHONE_TAKEN');
    expect(sms.sent.length).toBe(before);
  });

  it('CA-16: saved addresses: the first is the default, the default moves, removing it picks another', async () => {
    const c = await customer();
    const first = SavedAddress.parse((await c.me.post('/user/addresses', home).expect(201)).body);
    expect(first.isDefault).toBe(true);
    const office = SavedAddress.parse((await c.me.post('/user/addresses', { ...home, label: 'Office', makeDefault: true }).expect(201)).body);
    const list = () => c.me.get('/user/addresses').then((r) => SavedAddress.array().parse(r.body));
    expect((await list()).map((a) => [a.label, a.isDefault])).toEqual([
      ['Office', true],
      ['Home', false],
    ]);
    expect(errorCode((await c.me.patch(`/user/addresses/${office.id}`, { makeDefault: false })).body)).toBe('DEFAULT_ADDRESS_REQUIRED');
    await c.me.delete(`/user/addresses/${office.id}`).expect(204);
    expect((await list()).map((a) => [a.label, a.isDefault])).toEqual([['Home', true]]);
    expect((await c.me.post('/user/addresses', { ...home, lat: 91 })).status).toBe(400);
  });

  it('CA-16: a saved address keeps an optional note for the provider', async () => {
    const c = await customer();
    const added = SavedAddress.parse((await c.me.post('/user/addresses', { ...home, note: ' Blue gate, next to the bakery ' }).expect(201)).body);
    expect(added.note).toBe('Blue gate, next to the bakery');
    const cleared = SavedAddress.parse((await c.me.patch(`/user/addresses/${added.id}`, { note: null }).expect(200)).body);
    expect(cleared.note).toBeNull();
    expect((await c.me.post('/user/addresses', { ...home, note: 'x'.repeat(201) })).status).toBe(400);
  });

  it("CA-16: another customer's address is not found", async () => {
    const [owner, other] = [await customer(), await customer()];
    const address = SavedAddress.parse((await owner.me.post('/user/addresses', home)).body);
    expect((await other.me.patch(`/user/addresses/${address.id}`, { label: 'Mine' })).status).toBe(404);
    expect((await other.me.delete(`/user/addresses/${address.id}`)).status).toBe(404);
  });

  it('CA-16: 12 adds at once keep 10 addresses with exactly one default', async () => {
    const c = await customer();
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => c.me.post('/user/addresses', { ...home, label: `Place ${i}` })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.status !== 201).map((r) => errorCode(r.body))).toEqual(['ADDRESS_LIMIT', 'ADDRESS_LIMIT']);
    const rows = await prisma.savedAddress.findMany({ where: { userId: c.userId } });
    expect(rows).toHaveLength(10);
    expect(rows.filter((r) => r.isDefault)).toHaveLength(1);
  });

  it('push token: saved per device and removed on log out', async () => {
    const c = await customer();
    await c.me.put('/user/push-token', { token: `fcm-${c.userId}`, platform: 'android' }).expect(204);
    await c.me.put('/user/push-token', { token: `fcm-${c.userId}-2`, platform: 'android' }).expect(204);
    expect(await prisma.pushToken.findMany({ where: { userId: c.userId }, select: { token: true } })).toEqual([{ token: `fcm-${c.userId}-2` }]);

    const session = AuthSession.parse((await http().post('/auth/customer/log-in').send({ phone: c.phone, password: PASSWORD })).body);
    await as(session.accessToken).put('/user/push-token', { token: 'fcm-device-x', platform: 'ios' }).expect(204);
    await http().post('/auth/log-out').send({ refreshToken: session.refreshToken }).expect(204);
    expect(await prisma.pushToken.count({ where: { token: 'fcm-device-x' } })).toBe(0);
  });

  it('CA-18: delete account removes personal data, logs out everywhere, and the phone can sign up again', async () => {
    const c = await customer();
    await c.me.post('/user/addresses', home).expect(201);
    // A saved provider (the heart); the providers module checks it's live, so add the row directly.
    await prisma.savedProvider.create({ data: { userId: c.userId, orgId: newId(), createdAt: new Date() } });
    expect(errorCode((await c.me.post('/user/delete', { password: 'wrong-pass' })).body)).toBe('WRONG_PASSWORD');
    await c.me.post('/user/delete', { password: PASSWORD }).expect(204);

    for (const device of [c.me, c.other]) expect(errorCode((await device.get('/user')).body)).toBe('SESSION_ENDED');
    const row = await prisma.user.findUniqueOrThrow({ where: { id: c.userId } });
    expect(row).toMatchObject({ name: '', phone: null, email: null, passwordHash: null });
    expect(row.deletedAt).not.toBeNull();
    expect(await prisma.savedAddress.count({ where: { userId: c.userId } })).toBe(0);
    expect(await prisma.savedProvider.count({ where: { userId: c.userId } })).toBe(0);
    expect(await prisma.outboxEvent.count({ where: { type: 'UserDeleted', payload: { path: ['userId'], equals: c.userId } } })).toBe(1);

    expect((await http().post('/auth/customer/log-in').send({ phone: c.phone, password: PASSWORD })).status).toBe(401);
    const again = await http().post('/auth/customer/sign-up').send({ name: 'Siti', phone: c.phone, email: c.email, password: PASSWORD, acceptTerms: true });
    expect(again.status).toBe(201);
  });

  it('every /user route needs a log in', async () => {
    expect((await http().get('/user')).status).toBe(401);
    expect((await http().get('/user/addresses')).status).toBe(401);
  });
});
