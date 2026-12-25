import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminAuditEntry, ApiError, AuthSession, CurrentSession, SignUpResponse, VerifyPhoneResponse } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { EMAIL_SENDER } from '../src/modules/identity/application/ports/email-sender.port.js';
import { VERIFICATION_SENDER } from '../src/modules/identity/application/ports/verification-sender.port.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { FakeEmailSender, FakeVerificationSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const PASSWORD = 'a-long-admin-pass';
const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Sernus admin auth (e2e, roadmap 1.6)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const sms = new FakeVerificationSender();
  const mail = new FakeEmailSender();
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

  /** A new admin (as the admin command makes one). */
  const admin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Zahid', password: PASSWORD });
    return { email, adminId };
  };
  const logIn = (email: string, password = PASSWORD) => http().post('/auth/admin/log-in').send({ email, password });
  const entriesOf = (adminId: string) => prisma.adminAuditEntry.findMany({ where: { adminId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });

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

  it('SA-01: logs in with email and password, and every log in is in the admin log', async () => {
    const { email, adminId } = await admin();
    const res = await logIn(email);
    expect(res.status).toBe(200);
    const session = AuthSession.parse(res.body);

    expect(CurrentSession.parse((await http().get('/auth/session').set(bearer(session.accessToken))).body)).toMatchObject({ userId: adminId, kind: 'admin' });
    const log = AdminAuditEntry.array().parse((await http().get('/admin/audit-log').set(bearer(session.accessToken)).expect(200)).body);
    expect(log.find((e) => e.adminId === adminId)).toMatchObject({ action: 'admin.logged_in', targetType: 'session' });
    expect((await entriesOf(adminId)).map((e) => e.action)).toEqual(['admin.logged_in']);
  });

  it('SA-01: wrong passwords are refused and recorded; the 5th pauses log in for 15 minutes', async () => {
    const { email, adminId } = await admin();
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await logIn(email, 'wrong-password')).status);
    expect(statuses).toEqual([401, 401, 401, 401, 422]);
    const locked = await logIn(email);
    expect(errorCode(locked.body)).toBe('LOG_IN_LOCKED');
    expect((await entriesOf(adminId)).map((e) => e.action)).toEqual([...Array(5).fill('admin.log_in_failed'), 'admin.log_in_locked']);
  });

  it('only admin accounts reach admin routes, and an admin token reaches nothing else', async () => {
    const { email } = await admin();
    const adminToken = AuthSession.parse((await logIn(email)).body).accessToken;

    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const signUp = await http()
      .post('/auth/customer/sign-up')
      .send({ name: 'Siti', phone: `0813-${digits}`, email: `c.${digits}@example.com`, password: 'secret-pass', acceptTerms: true });
    const { verificationToken } = SignUpResponse.parse(signUp.body);
    const customer = VerifyPhoneResponse.parse(
      (await http().post('/auth/phone-verification/verify').send({ verificationToken, code: sms.lastCodeTo(`+62813${digits}`) })).body,
    );

    expect((await http().get('/admin/audit-log')).status).toBe(401);
    expect(errorCode((await http().get('/admin/audit-log').set(bearer(customer.accessToken))).body)).toBe('FORBIDDEN');
    expect(errorCode((await http().get('/user').set(bearer(adminToken))).body)).toBe('FORBIDDEN');
    expect(errorCode((await http().get('/user/addresses').set(bearer(adminToken))).body)).toBe('FORBIDDEN');
  });

  it('a customer email and password are not an admin log in', async () => {
    expect(errorCode((await logIn('someone@example.com', 'secret-pass')).body)).toBe('INVALID_CREDENTIALS');
  });

  it('forgot password: the reset link opens the admin web, works, and the reset is recorded', async () => {
    const { email, adminId } = await admin();
    await http().post('/auth/admin/forgot-password').send({ email }).expect(202);
    const handlers = app.get(OutboxHandlers);
    const [event] = await prisma.outboxEvent.findMany({ where: { type: 'PasswordResetRequested', payload: { path: ['userId'], equals: adminId } } });
    await handlers.get(event!.type, 'identity.send-email-link')!({ eventId: event!.id, type: event!.type, payload: event!.payload as object, occurredAt: event!.occurredAt.toISOString() });
    const message = mail.sent.find((m) => m.to === email)!;
    expect(message).toMatchObject({ kind: 'admin', purpose: 'reset_password' });

    await http().post('/auth/reset-password').send({ token: message.token, password: 'an-even-newer-pass' }).expect(200);
    expect((await logIn(email, 'an-even-newer-pass')).status).toBe(200);
    expect((await entriesOf(adminId)).map((e) => e.action)).toEqual(['admin.password_reset', 'admin.logged_in', 'admin.logged_in']);
  });

  it('the admin log is append-only in the database', async () => {
    const { adminId } = await admin();
    const created = await prisma.adminAuditEntry.findFirstOrThrow({ where: { targetId: adminId, action: 'admin.created' } });
    await expect(prisma.adminAuditEntry.update({ where: { id: created.id }, data: { action: 'admin.nothing' } })).rejects.toThrow('append-only');
    await expect(prisma.adminAuditEntry.delete({ where: { id: created.id } })).rejects.toThrow('append-only');
  });
});
