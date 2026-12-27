import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, OperatorCandidate, ProviderBusiness, RescheduleResult } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { ExpireRescheduleUseCase, SweepReschedulesUseCase } from '../src/modules/booking/application/reschedule-booking.use-case.js';
import { BOOKING_REPOSITORY, type BookingRepository } from '../src/modules/booking/application/ports/booking.repository.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { drainSweep } from './support/sweeps.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('Reschedule (e2e, roadmap 6.6)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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

  const account = async (kind: 'staff' | 'customer') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  /** A live business open 08:00–17:00 every day with one hourly service; the Owner (takes jobs), an Admin (doesn't) and an Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Resched ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const { id: ownerMemberId } = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    /** A Pending booking by a new customer (one ongoing service per customer and business), or by `customer`. */
    const book = async (time = '10:00', customer?: { auth: string; userId: string }) => {
      const who = customer ?? (await account('customer'));
      const booking = CustomerBooking.parse(
        (await http().post('/bookings').set('authorization', who.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start: at(day(3), time), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
      );
      return { ...booking, customer: who };
    };
    return { orgId, serviceId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const confirm = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/confirm`, auth, body);
  const active = (bookingId: string) => prisma.assignment.findMany({ where: { bookingId, endedAt: null }, select: { memberId: true } });
  const outbox = async (type: string, match: Record<string, string>) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };


  const reschedule = (auth: string, id: string, body: Record<string, unknown>) => post(`/bookings/${id}/reschedule`, auth, body);
  const withdraw = (auth: string, id: string, version: number) => post(`/bookings/${id}/reschedule/withdraw`, auth, { version });
  const accept = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/reschedule/accept`, auth, body);
  const decline = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/reschedule/decline`, auth, body);
  const hold = (bookingId: string) => prisma.slotHold.findFirstOrThrow({ where: { bookingId, releasedAt: null } });
  const stored = (id: string) => prisma.booking.findUniqueOrThrow({ where: { id } });
  const requests = (bookingId: string) => prisma.rescheduleRequest.findMany({ where: { bookingId }, orderBy: { requestedAt: 'asc' } });
  const code = (res: { body: unknown }) => errorOf(res.body).code;

  it('RC-01: a Pending booking simply moves, with its hold; its timers follow the new time', async () => {
    const { book } = await business();
    const booking = await book('10:00');
    const result = RescheduleResult.parse((await reschedule(booking.customer.auth, booking.id, { version: 0, start: at(day(3), '14:00') }).expect(200)).body);
    expect(result).toEqual({ id: booking.id, status: 'pending', version: 1, startsAt: at(day(3), '14:00'), endsAt: at(day(3), '15:00'), allDay: false, reschedule: null });
    expect(await stored(booking.id)).toMatchObject({ scheduledAt: new Date(at(day(3), '14:00')), version: 1 });
    expect(await hold(booking.id)).toMatchObject({ start: new Date(at(day(3), '14:00')), end: new Date(at(day(3), '15:00')), memberId: null });
    expect(await requests(booking.id)).toEqual([]);
    const [event] = await outbox('BookingRescheduled', { bookingId: booking.id });
    expect(event?.payload).toMatchObject({ status: 'pending', from: { startsAt: at(day(3), '10:00') }, to: { startsAt: at(day(3), '14:00') }, requestId: null });
    await app.get(OutboxHandlers).get('BookingRescheduled', 'booking.reschedule-timers')!(event!);
  });

  it('RC-01: a time nobody is free is refused and nothing moves; the same time is SAME_TIME', async () => {
    const { book } = await business();
    // The Owner and the Operator take jobs: two bookings fill 14:00.
    await book('14:00');
    await book('14:00');
    const booking = await book('10:00');
    expect(code(await reschedule(booking.customer.auth, booking.id, { version: 0, start: at(day(3), '14:00') }).expect(422))).toBe('SLOT_TAKEN');
    expect(code(await reschedule(booking.customer.auth, booking.id, { version: 0, start: at(day(3), '10:30') }).expect(422))).toBe('SLOT_NOT_OFFERED');
    expect(code(await reschedule(booking.customer.auth, booking.id, { version: 0, date: day(4) }).expect(422))).toBe('SLOT_NOT_OFFERED');
    expect(code(await reschedule(booking.customer.auth, booking.id, { version: 0, start: at(day(3), '10:00') }).expect(422))).toBe('SAME_TIME');
    expect(await stored(booking.id)).toMatchObject({ scheduledAt: new Date(at(day(3), '10:00')), version: 0 });
    expect(await hold(booking.id)).toMatchObject({ start: new Date(at(day(3), '10:00')) });
  });

  it('RC-02, RC-03: a Booked booking’s request waits at the original time; accepting with an operator free then moves it', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);

    const asked = RescheduleResult.parse((await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200)).body);
    expect(asked).toMatchObject({ status: 'booked', version: 2, startsAt: at(day(3), '10:00'), reschedule: { status: 'pending', startsAt: at(day(3), '15:00'), answerBy: at(day(3), '09:00') } });
    expect(await hold(booking.id)).toMatchObject({ start: new Date(at(day(3), '10:00')), memberId: operator.memberId });
    const [requested] = await outbox('RescheduleRequested', { bookingId: booking.id });
    expect(requested?.payload).toMatchObject({ requestId: asked.reschedule!.id, answerBy: at(day(3), '09:00') });
    await app.get(OutboxHandlers).get('RescheduleRequested', 'booking.reschedule-expiry-timer')!(requested!);
    expect(code(await reschedule(booking.customer.auth, booking.id, { version: 2, start: at(day(3), '16:00') }).expect(422))).toBe('RESCHEDULE_PENDING');

    // The picker at the requested time; the operator's own job doesn't count against them.
    const rows = OperatorCandidate.array().parse((await http().get(`/provider/bookings/${booking.id}/candidates?for=reschedule`).set('authorization', admin.auth).expect(200)).body);
    expect(rows.find((r) => r.memberId === operator.memberId)).toMatchObject({ available: true, current: true });
    expect((await accept(operator.auth, booking.id, { version: 2, memberId: operator.memberId })).status).toBe(403);

    const accepted = RescheduleResult.parse((await accept(owner.auth, booking.id, { version: 2, memberId: operator.memberId }).expect(200)).body);
    expect(accepted).toMatchObject({ status: 'booked', version: 3, startsAt: at(day(3), '15:00'), endsAt: at(day(3), '16:00'), reschedule: { status: 'accepted' } });
    expect(await hold(booking.id)).toMatchObject({ start: new Date(at(day(3), '15:00')), memberId: operator.memberId });
    expect(await active(booking.id)).toEqual([{ memberId: operator.memberId }]);
    expect(await requests(booking.id)).toMatchObject([{ status: 'accepted', decidedBy: owner.userId }]);
    const [moved] = await outbox('BookingRescheduled', { bookingId: booking.id });
    expect(moved?.payload).toMatchObject({ status: 'booked', requestId: asked.reschedule!.id });
  });

  it('RC-03: accepting with another operator hands the job over; one not free then is refused and nothing changes', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    const other = await book('15:00');
    await confirm(admin.auth, other.id, { version: 0, memberId: owner.memberId }).expect(200);
    await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200);

    const refused = errorOf((await accept(admin.auth, booking.id, { version: 2, memberId: owner.memberId }).expect(422)).body);
    expect(refused).toMatchObject({ code: 'MEMBER_UNAVAILABLE', details: { conflicts: ['overlap'] } });
    expect(await stored(booking.id)).toMatchObject({ scheduledAt: new Date(at(day(3), '10:00')), version: 2 });
    expect(await requests(booking.id)).toMatchObject([{ status: 'pending' }]);
    expect(await hold(booking.id)).toMatchObject({ start: new Date(at(day(3), '10:00')), memberId: operator.memberId });

    await prisma.booking.update({ where: { id: other.id }, data: { scheduledAt: new Date(at(day(3), '12:00')), endsAt: new Date(at(day(3), '13:00')) } });
    await prisma.slotHold.updateMany({ where: { bookingId: other.id }, data: { start: new Date(at(day(3), '12:00')), end: new Date(at(day(3), '13:00')) } });
    await accept(admin.auth, booking.id, { version: 2, memberId: owner.memberId }).expect(200);
    expect(await active(booking.id)).toEqual([{ memberId: owner.memberId }]);
    const [assigned] = await outbox('OperatorAssigned', { bookingId: booking.id, reason: 'rescheduled' });
    expect(assigned?.payload).toMatchObject({ memberId: owner.memberId, previousMemberId: operator.memberId });
  });

  it('RC-04: the provider declines with a reason; the customer withdraws and asks again', async () => {
    const { admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200);
    expect(code(await decline(admin.auth, booking.id, { version: 2, reason: ' ' }).expect(400))).toBe('VALIDATION_FAILED');
    const declined = RescheduleResult.parse((await decline(admin.auth, booking.id, { version: 2, reason: 'Fully booked that afternoon' }).expect(200)).body);
    expect(declined).toMatchObject({ version: 3, startsAt: at(day(3), '10:00'), reschedule: { status: 'declined', reason: 'Fully booked that afternoon' } });
    const [closed] = await outbox('RescheduleRequestClosed', { bookingId: booking.id, outcome: 'declined' });
    expect(JSON.stringify(closed?.payload)).not.toContain('Fully booked');

    await reschedule(booking.customer.auth, booking.id, { version: 3, start: at(day(3), '16:00') }).expect(200);
    expect(RescheduleResult.parse((await withdraw(booking.customer.auth, booking.id, 4).expect(200)).body).reschedule).toMatchObject({ status: 'withdrawn' });
    expect(code(await withdraw(booking.customer.auth, booking.id, 5).expect(422))).toBe('NO_RESCHEDULE_REQUEST');
    await reschedule(booking.customer.auth, booking.id, { version: 5, start: at(day(3), '13:00') }).expect(200);
    expect((await requests(booking.id)).map((r) => r.status)).toEqual(['declined', 'withdrawn', 'pending']);
    expect(code(await decline(admin.auth, booking.id, { version: 5, reason: 'No' }).expect(409))).toBe('CONFLICT');
  });

  it('RC-05, RC-05a: unanswered by 1 hour before the start it expires (the job, or the sweep); accepting after is refused', async () => {
    const { admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    const asked = RescheduleResult.parse((await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200)).body);
    expect(await app.get(ExpireRescheduleUseCase).execute(booking.id, asked.reschedule!.id)).toBe(false);
    const due = async () => (await app.get<BookingRepository>(BOOKING_REPOSITORY).reschedulesPastAnswer(new Date(), 1000)).map((r) => r.bookingId);
    expect(await due()).not.toContain(booking.id);
    await prisma.rescheduleRequest.update({ where: { id: asked.reschedule!.id }, data: { answerBy: new Date(Date.now() - 1_000) } });
    expect(code(await accept(admin.auth, booking.id, { version: 2, memberId: operator.memberId }).expect(422))).toBe('RESCHEDULE_EXPIRED');
    expect(await due()).toContain(booking.id);
    expect(await drainSweep(() => app.get(SweepReschedulesUseCase).execute())).toBeGreaterThanOrEqual(1);
    expect(await requests(booking.id)).toMatchObject([{ status: 'expired', decidedBy: null }]);
    expect(await stored(booking.id)).toMatchObject({ scheduledAt: new Date(at(day(3), '10:00')), version: 3 });
    expect(await app.get(ExpireRescheduleUseCase).execute(booking.id, asked.reschedule!.id)).toBe(false);
  });

  it('RC-06: locked within 2 hours; a cancel closes a waiting request; someone else’s booking is not found', async () => {
    const { admin, operator, book } = await business();
    const booking = await book('10:00');
    const stranger = await account('customer');
    expect(code(await reschedule(stranger.auth, booking.id, { version: 0, start: at(day(3), '14:00') }).expect(404))).toBe('NOT_FOUND');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200);
    await post(`/bookings/${booking.id}/cancel`, booking.customer.auth, { version: 2, reason: 'changed_plans' }).expect(200);
    expect(await requests(booking.id)).toMatchObject([{ status: 'cancelled' }]);

    const soon = await book('11:00');
    await prisma.booking.update({ where: { id: soon.id }, data: { scheduledAt: new Date(Date.now() + 2 * 3_600_000 - 60_000), endsAt: new Date(Date.now() + 3 * 3_600_000) } });
    expect(code(await reschedule(soon.customer.auth, soon.id, { version: 0, start: at(day(3), '14:00') }).expect(422))).toBe('BOOKING_LOCKED');
  });

  it('pausing the service waits until a reschedule request is answered (from 6.3)', async () => {
    const { owner, admin, operator, serviceId, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200);
    const pause = () => http().post(`/provider/services/${serviceId}/pause`).set('authorization', owner.auth).set('idempotency-key', newId()).send();
    expect(errorOf((await pause().expect(422)).body)).toMatchObject({ code: 'SERVICE_HAS_PENDING', details: { bookingIds: [booking.id] } });
    await decline(admin.auth, booking.id, { version: 2, reason: 'No' }).expect(200);
    await pause().expect(200);
  });

  it('a Pending booking’s new time and a decline at once: one goes through, the other is told the booking changed (one lock order)', async () => {
    const { admin, book } = await business();
    // A new time each round: one business, two members who take jobs.
    for (const time of ['11:00', '12:00', '13:00', '14:00', '15:00']) {
      const booking = await book('10:00');
      const results = await Promise.all([
        reschedule(booking.customer.auth, booking.id, { version: 0, start: at(day(3), time) }),
        post(`/provider/bookings/${booking.id}/decline`, admin.auth, { version: 0, reason: 'Fully booked' }),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    }
  });

  it('two answers at once: exactly one goes through, the other is told the booking changed', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await reschedule(booking.customer.auth, booking.id, { version: 1, start: at(day(3), '15:00') }).expect(200);
    const results = await Promise.all([
      accept(owner.auth, booking.id, { version: 2, memberId: operator.memberId }),
      withdraw(booking.customer.auth, booking.id, 2),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect((await stored(booking.id)).version).toBe(3);
    expect((await requests(booking.id)).filter((r) => r.status === 'pending')).toEqual([]);
  });
});
