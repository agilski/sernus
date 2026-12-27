import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminStatementSummary, AdminStatementView, ApiError, AuthSession, CustomerBooking, ProviderBusiness, ProviderSearchResult, ProviderStatements, PublicProviderProfile, StatementView } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { IssueStatementsUseCase, StatementTimersUseCase } from '../src/modules/billing/application/statements.js';
import { statementMonthOf, statementOverdueAt, statementPauseAt, statementReminderTimes, nextMonth, monthRange } from '../src/modules/billing/domain/statement-calendar.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. A business has one admin fee entry this
// month (WIB); the statement is issued as on the 1st of next month (`issue(now)` with that time), and
// the timers run at their exact times. Everything else runs on the real clock, so the statement is due.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const PASSWORD = 'a-long-admin-pass';

describe('Admin fee statements (e2e, roadmap 13.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();
  const month = () => statementMonthOf(new Date());
  /** 02:00 WIB on the 1st of next month: when this month's statements are issued. */
  const issueTime = () => new Date(monthRange(nextMonth(month())).from.getTime() + 2 * 3_600_000);

  // The first issue of a run covers every business with fees this month (other specs' too).
  vi.setConfig({ testTimeout: 30_000 });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(STORAGE)
      .useValue(new FakeStorage())
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62818${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const sernus = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Finance', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { userId: adminId, auth: `Bearer ${session.accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: who.userId, role, joinedAt: new Date() } });
    return who;
  };

  const post = (path: string, auth: string, body: Record<string, unknown> = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  const proofFile = async (ownerId: string) => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose: 'payment_proof', status: 'ready', contentType: 'image/jpeg', size: 1000, objectKey: `media/${id}/full.jpg`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** A live business with an Admin and an Operator, a pending booking, and one Rp 5.000 admin fee on it this month. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    const name = `Statement ${orgId.slice(-8)}`;
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const customer = await account('customer');
    const booking = CustomerBooking.parse((await post('/bookings', customer.auth, { services: [{ serviceId }], start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body);
    await prisma.adminFeeEntry.create({ data: { id: newId(), bookingId: booking.id, invoiceId: newId(), orgId, amount: 5_000, waived: false, completedAt: now } });
    return { orgId, name, serviceId, owner, admin, operator, booking };
  };

  type Setup = Awaited<ReturnType<typeof business>>;
  const issued = async (s: Setup) => {
    await app.get(IssueStatementsUseCase).issue(issueTime());
    const list = ProviderStatements.parse((await get('/provider/statements', s.owner.auth).expect(200)).body);
    expect(list.statements).toHaveLength(1);
    return list.statements[0]!;
  };
  const view = async (auth: string, id: string) => StatementView.parse((await get(`/provider/statements/${id}`, auth).expect(200)).body);
  const adminView = async (auth: string, id: string) => AdminStatementView.parse((await get(`/admin/statements/${id}`, auth).expect(200)).body);

  it('AF-01..03: issued on the 1st, a proof, Sernus rejects it with a reason, a second proof, marked paid', async () => {
    const s = await business();
    const admin = await sernus();
    const summary = await issued(s);
    expect(summary).toMatchObject({ month: month(), status: 'due', amountDue: 5_000, feesTotal: 5_000, bookingCount: 1, sernusRefundsTotal: 0, paidAt: null, bookingsPaused: false });
    expect(summary.reference).toMatch(/^ADM-\d{4}-\d{4,5}$/);

    // Issuing again (the 15-minute task) adds nothing.
    await app.get(IssueStatementsUseCase).issue(issueTime());
    expect(ProviderStatements.parse((await get('/provider/statements', s.admin.auth).expect(200)).body).statements.map((x) => x.id)).toEqual([summary.id]);

    const detail = await view(s.owner.auth, summary.id);
    expect(detail.lines).toEqual([expect.objectContaining({ kind: 'admin_fee', bookingId: s.booking.id, reference: s.booking.referenceNo, title: 'AC cleaning', amount: 5_000, waived: false })]);
    expect(detail).toMatchObject({ version: 0, proof: null, rejection: null });

    // Operators don't see the business's statements; another business doesn't either.
    await get('/provider/statements', s.operator.auth).expect(403);
    const other = await business();
    await get(`/provider/statements/${summary.id}`, other.owner.auth).expect(404);

    const first = await proofFile(s.admin.userId);
    expect(errorOf((await post(`/provider/statements/${summary.id}/proof`, s.operator.auth, { version: 0, proofMediaId: first }).expect(403)).body).code).toBe('FORBIDDEN');
    const sent = StatementView.parse((await post(`/provider/statements/${summary.id}/proof`, s.admin.auth, { version: 0, proofMediaId: first }).expect(200)).body);
    expect(sent).toMatchObject({ status: 'proof_sent', proof: { id: first } });
    expect(errorOf((await post(`/provider/statements/${summary.id}/proof`, s.owner.auth, { version: 0, proofMediaId: await proofFile(s.owner.userId) }).expect(409)).body).code).toBe('CONFLICT');

    // The proof opens for Sernus and the business's Owner and Admins only.
    await get(`/media/${first}`, admin.auth).expect(200);
    await get(`/media/${first}`, s.owner.auth).expect(200);
    await get(`/media/${first}`, s.operator.auth).expect(404);

    const queue = AdminStatementSummary.array().parse((await get('/admin/statements', admin.auth).query({ status: 'proof_sent' }).expect(200)).body);
    expect(queue.find((x) => x.id === summary.id)).toMatchObject({ orgId: s.orgId, businessName: s.name });
    await get('/admin/statements', s.owner.auth).expect(403);

    const rejected = AdminStatementView.parse((await post(`/admin/statements/${summary.id}/reject-proof`, admin.auth, { version: sent.version, reason: 'The amount on the proof is Rp 500.' }).expect(200)).body);
    expect(rejected).toMatchObject({ status: 'due', dueOn: summary.dueOn, rejection: { reason: 'The amount on the proof is Rp 500.' } });
    expect((await view(s.owner.auth, summary.id)).rejection).toMatchObject({ reason: 'The amount on the proof is Rp 500.' });
    expect(errorOf((await post(`/admin/statements/${summary.id}/reject-proof`, admin.auth, { version: rejected.version, reason: 'again' }).expect(422)).body).code).toBe('NO_PROOF');

    const second = await proofFile(s.owner.userId);
    const resent = StatementView.parse((await post(`/provider/statements/${summary.id}/proof`, s.owner.auth, { version: rejected.version, proofMediaId: second }).expect(200)).body);
    expect(resent).toMatchObject({ status: 'proof_sent', rejection: null, proof: { id: second } });

    // A proof sent after a rejection doesn't hold off the pause: still waiting on the 22nd, bookings pause.
    await app.get(StatementTimersUseCase).run(statementPauseAt(month()));
    expect((await prisma.providerOrg.findUniqueOrThrow({ where: { id: s.orgId } })).bookingsPaused).toBe(true);
    expect(await view(s.owner.auth, summary.id)).toMatchObject({ status: 'proof_sent', bookingsPaused: true });

    const paid = AdminStatementView.parse((await post(`/admin/statements/${summary.id}/mark-paid`, admin.auth, { version: (await adminView(admin.auth, summary.id)).version }).expect(200)).body);
    expect(paid).toMatchObject({ status: 'paid', payTo: null });
    expect((await prisma.providerOrg.findUniqueOrThrow({ where: { id: s.orgId } })).bookingsPaused).toBe(false);
    expect(paid.paidAt).not.toBeNull();

    const log = await prisma.adminAuditEntry.findMany({ where: { adminId: admin.userId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => e.action).filter((a) => a.startsWith('statement.'))).toEqual(['statement.proof_rejected', 'statement.marked_paid']);
    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['statementId'], equals: summary.id } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => [e.type, (e.payload as { round: number }).round])).toEqual([
      ['StatementIssued', 0],
      ['StatementProofSent', 0],
      ['StatementProofRejected', 1],
      ['StatementProofSent', 1],
      ['StatementBookingsPaused', 1],
      ['StatementPaid', 1],
    ]);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain('Rp 500');
  });

  it('AF-04: reminders on the 12th and 15th, overdue on the 16th, new bookings paused on the 22nd; a proof lifts the pause', async () => {
    const s = await business();
    const admin = await sernus();
    const summary = await issued(s);
    const timers = app.get(StatementTimersUseCase);
    const [twelfth, fifteenth] = statementReminderTimes(month());
    await timers.run(new Date(twelfth!.getTime() - 60_000));
    await timers.run(twelfth!);
    await timers.run(twelfth!);
    await timers.run(fifteenth!);
    await timers.run(statementOverdueAt(month()));
    expect((await view(s.owner.auth, summary.id)).status).toBe('overdue');
    expect(ProviderStatements.parse((await get('/provider/statements', s.owner.auth).expect(200)).body).banner).toMatchObject({ kind: 'overdue', statementId: summary.id });
    expect((await prisma.providerOrg.findUniqueOrThrow({ where: { id: s.orgId } })).bookingsPaused).toBe(false);

    await timers.run(statementPauseAt(month()));
    expect((await prisma.providerOrg.findUniqueOrThrow({ where: { id: s.orgId } })).bookingsPaused).toBe(true);
    const list = ProviderStatements.parse((await get('/provider/statements', s.owner.auth).expect(200)).body);
    expect(list.banner).toMatchObject({ kind: 'paused', statementId: summary.id, reference: summary.reference });
    expect(list.statements[0]).toMatchObject({ status: 'overdue', bookingsPaused: true });

    // Customers can't book it, don't find it, and its profile says so.
    const customer = await account('customer');
    expect(errorOf((await post('/bookings', customer.auth, { services: [{ serviceId: s.serviceId }], start: at(day(4), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(422)).body).code).toBe('BOOKINGS_PAUSED');
    const found = ProviderSearchResult.parse((await http().get('/providers').query({ q: s.name }).expect(200)).body);
    expect(found.items.map((c) => c.id)).not.toContain(s.orgId);
    const profile = PublicProviderProfile.parse((await http().get(`/providers/${s.orgId}`).expect(200)).body);
    expect(profile).toMatchObject({ acceptingBookings: false, nextFreeSlot: null });

    // A proof stops the clock: bookings open again while Sernus checks it.
    const detail = await view(s.owner.auth, summary.id);
    await post(`/provider/statements/${summary.id}/proof`, s.owner.auth, { version: detail.version, proofMediaId: await proofFile(s.owner.userId) }).expect(200);
    expect((await prisma.providerOrg.findUniqueOrThrow({ where: { id: s.orgId } })).bookingsPaused).toBe(false);
    expect(PublicProviderProfile.parse((await http().get(`/providers/${s.orgId}`).expect(200)).body).acceptingBookings).toBe(true);
    expect(ProviderSearchResult.parse((await http().get('/providers').query({ q: s.name }).expect(200)).body).items.map((c) => c.id)).toContain(s.orgId);

    const version = (await adminView(admin.auth, summary.id)).version;
    await post(`/admin/statements/${summary.id}/mark-paid`, admin.auth, { version }).expect(200);
    expect(ProviderStatements.parse((await get('/provider/statements', s.owner.auth).expect(200)).body).banner).toBeNull();

    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['statementId'], equals: summary.id } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => [e.type, (e.payload as { n?: number }).n ?? null])).toEqual([
      ['StatementIssued', null],
      ['StatementReminderDue', 1],
      ['StatementReminderDue', 2],
      ['StatementOverdue', null],
      ['StatementBookingsPaused', null],
      ['StatementProofSent', null],
      ['StatementPaid', null],
    ]);
  });

  it('Sernus reminds by hand while it is unpaid', async () => {
    const s = await business();
    const admin = await sernus();
    const summary = await issued(s);
    const reminded = AdminStatementView.parse((await post(`/admin/statements/${summary.id}/remind`, admin.auth, { version: 0 }).expect(200)).body);
    expect(reminded.status).toBe('due');
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'StatementReminderDue', payload: { path: ['statementId'], equals: summary.id } } });
    expect(event.payload).toMatchObject({ manual: true });
    expect(await prisma.adminAuditEntry.count({ where: { adminId: admin.userId, action: 'statement.reminded' } })).toBe(1);
  });
});
