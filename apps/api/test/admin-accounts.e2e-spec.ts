import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminAccountSummary, AdminAccountView, AdminRevealedContact, ApiError, AuthSession } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { EMAIL_SENDER } from '../src/modules/identity/application/ports/email-sender.port.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { ConflictError } from '../src/shared/domain/errors.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeEmailSender } from './fakes/identity.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const PASSWORD = 'a-long-admin-pass';

describe('Account support (e2e, roadmap 13.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const mail = new FakeEmailSender();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(EMAIL_SENDER)
      .useValue(mail)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer', opts: { confirmed?: boolean } = {}) => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const email = `acc.${Date.now()}.${digits}@example.com`;
    const builder = aUser().withId(newId()).withKind(kind).withPhone(`+62819${digits}`).withName(`Support ${digits}`).withEmail(email).verified();
    const user = (opts.confirmed ? builder.emailConfirmed() : builder).build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, email, phone: `+62819${digits}`, digits, auth: `Bearer ${accessToken}` };
  };

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Support', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, email, auth: `Bearer ${session.accessToken}` };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) =>
    http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);
  const auditOf = (targetId: string) => prisma.adminAuditEntry.findMany({ where: { targetId }, orderBy: { at: 'asc' } });

  /** Does what the worker does for one handler, on the user's outbox events. */
  const runHandler = async (userId: string, type: string, name: string) => {
    const handler = app.get(OutboxHandlers).get(type, name)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['userId'], equals: userId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await handler({ eventId: row.id, type: row.type, payload: row.payload as Record<string, unknown>, occurredAt: row.occurredAt.toISOString() });
  };

  it('finds an account by phone, masked; unlocks it; moves its email and tells the old address once', async () => {
    const admin = await sernusAdmin();
    const siti = await account('customer', { confirmed: true });

    // Only Sernus admins.
    await get(`/admin/accounts?q=${siti.digits}`, siti.auth).expect(403);

    const hits = AdminAccountSummary.array().parse((await get(`/admin/accounts?q=0819${siti.digits}`, admin.auth).expect(200)).body);
    expect(hits).toEqual([expect.objectContaining({ id: siti.userId, kind: 'customer', phone: `+6281******${siti.digits.slice(-4)}`, email: 'a***@example.com' })]);
    expect(JSON.stringify(hits)).not.toContain(siti.email);
    // Never a Sernus admin.
    expect((await get(`/admin/accounts?q=${admin.email}`, admin.auth).expect(200)).body).toEqual([]);

    // Unlock: refused while nothing is paused; then after 5 wrong passwords.
    expect(errorOf((await post(`/admin/accounts/${siti.userId}/unlock`, admin.auth, { check: 'phone_call' }).expect(422)).body).code).toBe('NOT_LOCKED');
    await prisma.user.update({ where: { id: siti.userId }, data: { failedLogIns: 5, logInLockedUntil: new Date(Date.now() + 15 * 60_000) } });
    const unlocked = AdminAccountView.parse((await post(`/admin/accounts/${siti.userId}/unlock`, admin.auth, { check: 'phone_call' }).expect(200)).body);
    expect(unlocked.logInLockedUntil).toBeNull();
    expect(await prisma.user.findUniqueOrThrow({ where: { id: siti.userId } })).toMatchObject({ failedLogIns: 0, logInLockedUntil: null });

    // Owner confirmed is no check for a customer.
    const refused = await post(`/admin/accounts/${siti.userId}/email`, admin.auth, { check: 'owner_confirmed', email: 'x@example.com' }).expect(422);
    expect(errorOf(refused.body).code).toBe('SUPPORT_CHECK_NOT_ENOUGH');

    const newEmail = `new.${siti.digits}@example.com`;
    const moved = AdminAccountView.parse((await post(`/admin/accounts/${siti.userId}/email`, admin.auth, { check: 'id_document', email: newEmail }).expect(200)).body);
    expect(moved).toMatchObject({ email: 'n***@example.com', emailConfirmed: false });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: siti.userId } })).toMatchObject({ email: newEmail, emailConfirmedAt: null });

    await runHandler(siti.userId, 'EmailChangedBySupport', 'identity.send-email-change-notice');
    await runHandler(siti.userId, 'EmailChangedBySupport', 'identity.send-email-change-notice');
    expect(mail.notices.filter((n) => n.userId === siti.userId)).toEqual([expect.objectContaining({ to: siti.email })]);
    const [notice] = await prisma.emailChangeNotice.findMany({ where: { userId: siti.userId } });
    expect(notice).toMatchObject({ oldEmail: null, sentAt: expect.any(Date) });

    await runHandler(siti.userId, 'EmailConfirmationRequested', 'identity.send-email-link');
    expect(mail.sent.filter((m) => m.userId === siti.userId).map((m) => [m.to, m.purpose])).toEqual([[newEmail, 'confirm_email']]);

    // A reset link needs a confirmed email.
    const noReset = await post(`/admin/accounts/${siti.userId}/resend-link`, admin.auth, { check: 'whatsapp', link: 'reset_password' }).expect(422);
    expect(errorOf(noReset.body).code).toBe('EMAIL_NOT_CONFIRMED');

    const audit = await auditOf(siti.userId);
    expect(audit.map((a) => [a.adminId, a.action, a.targetType, a.details])).toEqual([
      [admin.adminId, 'account.unlocked', 'user', { check: 'phone_call' }],
      [admin.adminId, 'account.email_changed', 'user', { check: 'id_document', oldEmailNotified: true }],
    ]);
    expect(JSON.stringify(audit)).not.toContain('example.com');
  });

  it('shows one contact in full with a reason, logs the field and reason only, and never for a non-admin (SA-05)', async () => {
    const admin = await sernusAdmin();
    const siti = await account('customer', { confirmed: true });
    const path = `/admin/accounts/${siti.userId}/reveal`;
    const reveal = (auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).send(body);

    await reveal(siti.auth, { field: 'phone', reason: 'support_request' }).expect(403);
    await reveal(admin.auth, { field: 'phone' }).expect(400);
    await reveal(admin.auth, { field: 'phone', reason: 'other', note: 'why' }).expect(400);
    await http().post(`/admin/accounts/${newId()}/reveal`).set('authorization', admin.auth).send({ field: 'phone', reason: 'other' }).expect(404);

    const newEmail = `pending.${siti.digits}@example.com`;
    await prisma.user.update({ where: { id: siti.userId }, data: { pendingEmail: newEmail } });
    const phone = AdminRevealedContact.parse((await reveal(admin.auth, { field: 'phone', reason: 'report' }).expect(200)).body);
    expect(phone).toEqual({ field: 'phone', value: siti.phone, pendingEmail: null });
    const email = AdminRevealedContact.parse((await reveal(admin.auth, { field: 'email', reason: 'legal_request' }).expect(200)).body);
    expect(email).toEqual({ field: 'email', value: siti.email, pendingEmail: newEmail });

    const audit = await auditOf(siti.userId);
    expect(audit.map((a) => [a.adminId, a.action, a.targetType, a.details])).toEqual([
      [admin.adminId, 'account.contact_revealed', 'user', { field: 'phone', reason: 'report' }],
      [admin.adminId, 'account.contact_revealed', 'user', { field: 'email', reason: 'legal_request' }],
    ]);
    expect(JSON.stringify(audit)).not.toContain('example.com');
    expect(JSON.stringify(audit)).not.toContain(siti.digits);
    // The holder isn't told: no event that could become a line, a push or an email.
    expect(await prisma.outboxEvent.count({ where: { payload: { path: ['userId'], equals: siti.userId } } })).toBe(0);
  });

  it('deletes an account with the same blockers as self-delete; a staff email needs the Owner or an ID', async () => {
    const admin = await sernusAdmin();
    const budi = await account('staff');
    const { id: orgId } = (await http().post('/provider/business').set('authorization', budi.auth).expect(201)).body as { id: string };

    const view = AdminAccountView.parse((await get(`/admin/accounts/${budi.userId}`, admin.auth).expect(200)).body);
    expect(view).toMatchObject({ kind: 'staff', team: { orgId, role: 'owner' }, deletionBlocker: 'in_team' });

    const weak = await post(`/admin/accounts/${budi.userId}/email`, admin.auth, { check: 'phone_call', email: `b.${budi.digits}@example.com` }).expect(422);
    expect(errorOf(weak.body).code).toBe('SUPPORT_CHECK_NOT_ENOUGH');

    // An Owner can't be vouched for by "Owner confirmed".
    const selfVouched = await post(`/admin/accounts/${budi.userId}/delete`, admin.auth, { check: 'owner_confirmed' }).expect(422);
    expect(errorOf(selfVouched.body).code).toBe('SUPPORT_CHECK_NOT_ENOUGH');
    const blocked = await post(`/admin/accounts/${budi.userId}/delete`, admin.auth, { check: 'id_document' }).expect(422);
    expect(errorOf(blocked.body)).toMatchObject({ code: 'ACCOUNT_DELETION_BLOCKED', details: { reason: 'in_team' } });

    const tari = await account('customer', { confirmed: true });
    await post(`/admin/accounts/${tari.userId}/resend-link`, admin.auth, { check: 'whatsapp', link: 'reset_password' }).expect(200);
    await post(`/admin/accounts/${tari.userId}/delete`, admin.auth, { check: 'phone_call' }).expect(204);
    await get(`/admin/accounts/${tari.userId}`, admin.auth).expect(404);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: tari.userId } })).deletedAt).not.toBeNull();
    expect((await auditOf(tari.userId)).map((a) => a.action)).toEqual(['account.reset_link_sent', 'account.deleted']);
    // Ended with the account: its session no longer works.
    await http().get('/user').set('authorization', tari.auth).expect(401);
  });

  it('a support email change loses to a change made meanwhile, and never writes onto a deleted account', async () => {
    const repo = app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY);
    const changeLoaded = async (userId: string) => {
      const user = (await repo.findById(userId))!;
      const seen = user.props();
      return { user, seen };
    };

    // The customer confirms another email between Sernus's read and write.
    const siti = await account('customer', { confirmed: true });
    const a = await changeLoaded(siti.userId);
    await prisma.user.update({ where: { id: siti.userId }, data: { email: `other.${siti.digits}@example.com` } });
    const oldA = a.user.changeEmailBySupport(`support.${siti.digits}@example.com`, newId(), new Date());
    await expect(repo.saveSupportEmailChange(a.user, a.seen, oldA ? { id: newId(), userId: siti.userId, oldEmail: oldA, createdAt: new Date() } : null, [])).rejects.toThrow(ConflictError);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: siti.userId } })).email).toBe(`other.${siti.digits}@example.com`);
    expect(await prisma.emailChangeNotice.count({ where: { userId: siti.userId } })).toBe(0);

    // The account is deleted meanwhile.
    const tari = await account('customer', { confirmed: true });
    const b = await changeLoaded(tari.userId);
    const doomed = (await repo.findById(tari.userId))!;
    doomed.delete(new Date());
    await repo.delete(doomed);
    b.user.changeEmailBySupport(`support.${tari.digits}@example.com`, newId(), new Date());
    await expect(repo.saveSupportEmailChange(b.user, b.seen, null, [])).rejects.toThrow(ConflictError);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: tari.userId } })).toMatchObject({ email: null, deletedAt: expect.any(Date) });
  });
});
