import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, CustomerBookingDetail, OperatorCandidate, OperatorJobCard, ProviderBusiness } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { RemindPicUseCase } from '../src/modules/booking/application/booking-timers.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: quotes are days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Person in charge (e2e, roadmap 12.4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const post = (path: string, auth: string, body: Record<string, unknown> = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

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
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'operator' | 'admin', takesJobs = false) => {
    const who = await account('staff');
    const memberId = newId();
    await prisma.providerMember.create({ data: { id: memberId, orgId, userId: who.userId, role, takesJobs, joinedAt: new Date() } });
    return { ...who, memberId };
  };

  /** Runs one handler for this booking's committed events of `type` (what the worker does). */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /**
   * A live AC business (its Owner takes jobs) with two operators, and a customer's quote job on
   * days 11 and 12, accepted with no deposit unless `deposit` says otherwise: Booked, days held.
   */
  const booked = async (deposit: { percent: number } | null = null) => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Pic ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.providerPaymentMethod.create({ data: { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya', isMain: true, createdAt: now } });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 2, status: 'active', createdAt: now, updatedAt: now },
    });
    const operator = await member(orgId, 'operator');
    const other = await member(orgId, 'operator');
    const customer = await account('customer');
    const made = CustomerBooking.parse(
      (await post('/quote-requests', customer.auth, { providerId: orgId, serviceId, startDate: day(10), days: 2, address: { address: 'Jl. Melati 12, Bekasi', ...PIN }, answers: { units: 12 } }).expect(201)).body,
    );
    await post(`/provider/bookings/${made.id}/quote`, owner.auth, {
      version: 0,
      lines: [{ description: 'Install split units', qty: 12, unitPrice: 750_000 }],
      schedule: [
        { date: day(11), start: '09:00', end: '15:00' },
        { date: day(12), start: '08:00', end: '17:00' },
      ],
      deposit,
      terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
      expiresAt: new Date(Date.now() + 72 * HOUR).toISOString(),
    }).expect(200);
    await post(`/bookings/${made.id}/quote/accept`, customer.auth, { version: 1, revision: 1, termsAccepted: true }).expect(200);
    return { orgId, owner, operator, other, customer, bookingId: made.id };
  };

  type Booked = Awaited<ReturnType<typeof booked>>;
  const assignPic = (s: Booked, memberId: string, auth = s.owner.auth, version = 2) => post(`/provider/bookings/${s.bookingId}/pic`, auth, { version, memberId });
  const holds = (bookingId: string) => prisma.slotHold.findMany({ where: { bookingId, releasedAt: null }, orderBy: { start: 'asc' } });
  const lines = (bookingId: string) => prisma.notification.findMany({ where: { linkId: bookingId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

  it('QT-12: the Owner assigns a PIC; every day is pinned to them; the customer sees the name only; the PIC gets the job and joins the chat', async () => {
    const s = await booked();
    const picker = OperatorCandidate.array().parse((await get(`/provider/bookings/${s.bookingId}/candidates`, s.owner.auth).expect(200)).body);
    expect(picker.find((c) => c.memberId === s.operator.memberId)).toMatchObject({ available: true, conflictDates: [], current: false });

    expect(BookingChange.parse((await assignPic(s, s.operator.memberId).expect(200)).body)).toEqual({ id: s.bookingId, status: 'booked', version: 2, operatorMemberId: s.operator.memberId });
    expect((await holds(s.bookingId)).map((h) => h.memberId)).toEqual([s.operator.memberId, s.operator.memberId]);
    expect(await prisma.assignment.findFirst({ where: { bookingId: s.bookingId, endedAt: null } })).toMatchObject({ kind: 'pic', memberId: s.operator.memberId });

    const mine = CustomerBookingDetail.parse((await get(`/bookings/${s.bookingId}`, s.customer.auth).expect(200)).body);
    expect(mine.operator).toEqual({ name: expect.any(String) });
    const jobs = OperatorJobCard.array().parse((await get('/provider/jobs?tab=upcoming', s.operator.auth).expect(200)).body);
    expect(jobs.map((j) => j.id)).toContain(s.bookingId);

    await runHandler('PicAssigned', 'notifications.notify', s.bookingId);
    expect((await lines(s.bookingId)).filter((l) => l.type.startsWith('pic') || l.type.startsWith('team_pic')).map((l) => [l.recipientKey, l.type])).toEqual([
      [`u:${s.operator.userId}`, 'pic_new'],
      [`u:${s.customer.userId}`, 'pic_assigned'],
      [`m:${s.orgId}`, 'team_pic_assigned'],
    ]);
    await runHandler('PicAssigned', 'messaging.pic-joins', s.bookingId);
    expect(await prisma.conversationMember.findMany({ where: { bookingId: s.bookingId, leftAt: null } })).toEqual([expect.objectContaining({ userId: s.operator.userId })]);
  });

  it('QT-14: changing the PIC moves every day to the new one; the old one leaves the chat and can’t start the job; the same member again is SAME_PIC', async () => {
    const s = await booked();
    await assignPic(s, s.operator.memberId).expect(200);
    await runHandler('PicAssigned', 'messaging.pic-joins', s.bookingId);
    await assignPic(s, s.other.memberId).expect(200);
    expect((await holds(s.bookingId)).map((h) => h.memberId)).toEqual([s.other.memberId, s.other.memberId]);
    await runHandler('PicAssigned', 'messaging.pic-joins', s.bookingId);
    expect((await prisma.conversationMember.findMany({ where: { bookingId: s.bookingId, leftAt: null } })).map((m) => m.userId)).toEqual([s.other.userId]);
    await runHandler('PicAssigned', 'notifications.notify', s.bookingId);
    expect((await lines(s.bookingId)).filter((l) => ['pic_changed', 'pic_removed'].includes(l.type)).map((l) => [l.recipientKey, l.type])).toEqual([
      [`u:${s.customer.userId}`, 'pic_changed'],
      [`u:${s.operator.userId}`, 'pic_removed'],
    ]);
    await prisma.booking.update({ where: { id: s.bookingId }, data: { scheduledAt: new Date(Date.now() + HOUR) } });
    expect(errorOf((await post(`/provider/jobs/${s.bookingId}/start`, s.operator.auth, { version: 2 }).expect(403)).body).code).toBe('FORBIDDEN');
    expect(errorOf((await assignPic(s, s.other.memberId).expect(422)).body).code).toBe('SAME_PIC');
  });

  it('anyone who takes jobs can be PIC: an Admin only with Takes jobs on, the Owner themselves', async () => {
    const s = await booked();
    const admin = await member(s.orgId, 'admin');
    expect(errorOf((await assignPic(s, admin.memberId).expect(422)).body).code).toBe('NOT_JOB_TAKER');
    await prisma.providerMember.update({ where: { id: admin.memberId }, data: { takesJobs: true } });
    await assignPic(s, admin.memberId, admin.auth).expect(200);
    const ownerMember = await prisma.providerMember.findFirstOrThrow({ where: { orgId: s.orgId, role: 'owner' } });
    await assignPic(s, ownerMember.id).expect(200);
    expect(errorOf((await assignPic(s, s.other.memberId, s.operator.auth).expect(403)).body).code).toBe('FORBIDDEN');
  });

  it('refused before Booked (Deposit due), on a standard booking’s route, and the operator route refuses a quote job', async () => {
    const due = await booked({ percent: 30 });
    expect(errorOf((await assignPic(due, due.operator.memberId).expect(422)).body)).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'deposit_due' } });
    const s = await booked();
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/assign`, s.owner.auth, { version: 2, memberId: s.operator.memberId }).expect(422)).body).code).toBe('PIC_JOB');
    expect(errorOf((await assignPic(s, s.operator.memberId, s.owner.auth, 1).expect(409)).body).code).toBe('CONFLICT');
  });

  it('QT-15: the PIC starts from 2 hours before the first day (no trip) and finishes from the last day, with a photo', async () => {
    const s = await booked();
    await assignPic(s, s.operator.memberId).expect(200);
    expect(errorOf((await post(`/provider/jobs/${s.bookingId}/start`, s.operator.auth, { version: 2 }).expect(422)).body).code).toBe('START_TOO_EARLY');
    await prisma.booking.update({ where: { id: s.bookingId }, data: { scheduledAt: new Date(Date.now() + HOUR) } });
    expect(BookingChange.parse((await post(`/provider/jobs/${s.bookingId}/start`, s.operator.auth, { version: 2 }).expect(200)).body)).toMatchObject({ status: 'on_progress', version: 3 });

    // Changing the PIC mid-job (GAP-18) is open until Finished.
    await assignPic(s, s.other.memberId, s.owner.auth, 3).expect(200);
    await assignPic(s, s.operator.memberId, s.owner.auth, 3).expect(200);

    const photoId = newId();
    await prisma.mediaFile.create({
      data: { id: photoId, ownerId: s.operator.userId, purpose: 'work_evidence', status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${photoId}/full.webp`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    await post(`/provider/jobs/${s.bookingId}/evidence/photos`, s.operator.auth, { mediaId: photoId }).expect(200);
    expect(errorOf((await post(`/provider/jobs/${s.bookingId}/finish`, s.operator.auth, { version: 3 }).expect(422)).body)).toMatchObject({ code: 'FINISH_TOO_EARLY' });
    // The last day is today now.
    const quote = await prisma.quote.findFirstOrThrow({ where: { bookingId: s.bookingId }, orderBy: { revision: 'desc' } });
    const schedule = quote.schedule as { date: string; start: string; end: string }[];
    await prisma.quote.update({ where: { bookingId_revision: { bookingId: s.bookingId, revision: quote.revision } }, data: { schedule: [schedule[0]!, { ...schedule[1]!, date: day(0) }] } });
    expect(BookingChange.parse((await post(`/provider/jobs/${s.bookingId}/finish`, s.operator.auth, { version: 3 }).expect(200)).body)).toMatchObject({ status: 'finished' });
    expect(errorOf((await assignPic(s, s.other.memberId, s.owner.auth, 4).expect(422)).body)).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'finished' } });
  });

  it('QT-13: Booked with nobody in charge reminds the Owner and Admins 24 and 2 hours before; quiet once someone is', async () => {
    const s = await booked();
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
    const forStart = booking.scheduledAt.toISOString();
    expect(await app.get(RemindPicUseCase).execute(s.bookingId, forStart)).toBe(true);
    await runHandler('PicReminderDue', 'notifications.notify', s.bookingId);
    expect((await lines(s.bookingId)).filter((l) => l.type === 'pic_missing').map((l) => [l.recipientKey, l.kind, l.resolvedAt])).toEqual([[`m:${s.orgId}`, 'action', null]]);
    await assignPic(s, s.operator.memberId).expect(200);
    await runHandler('PicAssigned', 'notifications.notify', s.bookingId);
    expect((await lines(s.bookingId)).find((l) => l.type === 'pic_missing')?.resolvedAt).not.toBeNull();
    expect(await app.get(RemindPicUseCase).execute(s.bookingId, forStart)).toBe(false);
  });
});
