import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, MemberActivity, OperatorCandidate, ProviderBusiness } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('Assign an operator (e2e, roadmap 6.4)', () => {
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
      data: { name: `Dispatch ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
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
    /** A Pending booking by a new customer (one ongoing service per customer and business). */
    const book = async (time = '10:00') => {
      const customer = await account('customer');
      return CustomerBooking.parse(
        (await http().post('/bookings').set('authorization', customer.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start: at(day(3), time), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
      );
    };
    return { orgId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const confirm = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/confirm`, auth, body);
  const assign = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/assign`, auth, body);
  const holder = async (bookingId: string) => (await prisma.slotHold.findFirstOrThrow({ where: { bookingId, releasedAt: null } })).memberId;
  const active = (bookingId: string) => prisma.assignment.findMany({ where: { bookingId, endedAt: null }, select: { memberId: true } });
  const outbox = async (type: string, match: Record<string, string>) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };

  it('LC-01: confirm needs an operator; the booking, its hold and the assignment change together', async () => {
    const { admin, operator, book } = await business();
    const booking = await book();
    expect(errorOf((await confirm(admin.auth, booking.id, { version: 0 }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(BookingChange.parse((await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200)).body)).toEqual({
      id: booking.id,
      status: 'booked',
      version: 1,
      operatorMemberId: operator.memberId,
    });
    expect(await holder(booking.id)).toBe(operator.memberId);
    expect(await prisma.assignment.findFirst({ where: { bookingId: booking.id } })).toMatchObject({ memberId: operator.memberId, kind: 'operator', assignedBy: admin.userId, endedAt: null });
    expect((await outbox('OperatorAssigned', { bookingId: booking.id }))[0]?.payload).toMatchObject({ memberId: operator.memberId, previousMemberId: null, reason: 'confirmed' });
  });

  it('LC-01a: no confirm with someone who doesn’t take jobs or isn’t free; the booking stays Pending', async () => {
    const { owner, admin, operator, book } = await business();
    const first = await book('10:00');
    const second = await book('10:00');
    expect(errorOf((await confirm(owner.auth, first.id, { version: 0, memberId: admin.memberId }).expect(422)).body).code).toBe('NOT_JOB_TAKER');
    expect(errorOf((await confirm(owner.auth, first.id, { version: 0, memberId: newId() }).expect(422)).body).code).toBe('NOT_JOB_TAKER');
    await confirm(owner.auth, first.id, { version: 0, memberId: operator.memberId }).expect(200);
    expect(errorOf((await confirm(owner.auth, second.id, { version: 0, memberId: operator.memberId }).expect(422)).body)).toMatchObject({ code: 'MEMBER_UNAVAILABLE', details: { conflicts: ['overlap'] } });
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: 'pending', version: 0 });
    expect(await holder(second.id)).toBeNull();
    expect(await active(second.id)).toEqual([]);
    await confirm(owner.auth, second.id, { version: 0, memberId: owner.memberId }).expect(200);
  });

  it('LC-04, LC-04c, LC-04e: reassign a Booked job; the picker shows who has it; same person, a Pending booking or a started job are refused', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book();
    await confirm(admin.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(200);

    const rows = OperatorCandidate.array().parse((await http().get(`/provider/bookings/${booking.id}/candidates`).set('authorization', admin.auth).expect(200)).body);
    expect(rows.map((r) => [r.memberId, r.role, r.current, r.available])).toEqual(
      expect.arrayContaining([
        [owner.memberId, 'owner', true, true],
        [operator.memberId, 'operator', false, true],
      ]),
    );
    expect(rows.map((r) => r.memberId)).not.toContain(admin.memberId);
    await http().get(`/provider/bookings/${booking.id}/candidates`).set('authorization', operator.auth).expect(403);

    expect(errorOf((await assign(operator.auth, booking.id, { version: 1, memberId: operator.memberId }).expect(403)).body).code).toBe('FORBIDDEN');
    expect(BookingChange.parse((await assign(admin.auth, booking.id, { version: 1, memberId: operator.memberId }).expect(200)).body)).toEqual({ id: booking.id, status: 'booked', version: 1, operatorMemberId: operator.memberId });
    expect(await holder(booking.id)).toBe(operator.memberId);
    expect(await prisma.assignment.findMany({ where: { bookingId: booking.id }, orderBy: { assignedAt: 'asc' }, select: { memberId: true, endReason: true } })).toEqual([
      { memberId: owner.memberId, endReason: 'reassigned' },
      { memberId: operator.memberId, endReason: null },
    ]);
    expect(errorOf((await assign(admin.auth, booking.id, { version: 1, memberId: operator.memberId }).expect(422)).body).code).toBe('SAME_OPERATOR');
    expect(errorOf((await assign(admin.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(409)).body).code).toBe('CONFLICT');

    const pending = await book('13:00');
    expect(errorOf((await assign(admin.auth, pending.id, { version: 0, memberId: owner.memberId }).expect(422)).body)).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'pending' } });

    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'on_the_way' } });
    expect(errorOf((await assign(admin.auth, booking.id, { version: 1, memberId: owner.memberId }).expect(422)).body).code).toBe('JOB_STARTED');
  });

  it('LC-04d: two reassigns at once: the job ends up with one member, matching its hold', async () => {
    const { owner, admin, operator, orgId, book } = await business();
    const third = await member(orgId, 'operator');
    const booking = await book();
    await confirm(admin.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(200);
    const results = await Promise.all([assign(admin.auth, booking.id, { version: 1, memberId: operator.memberId }), assign(owner.auth, booking.id, { version: 1, memberId: third.memberId })]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const now = await active(booking.id);
    expect(now).toHaveLength(1);
    expect(await holder(booking.id)).toBe(now[0]?.memberId);
  });

  it('TM-08, TM-08b, TM-09: removing a member with upcoming jobs needs one replacement free for all; jobs move with the removal', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book();
    await confirm(owner.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    const remove = (query = '') => http().delete(`/provider/team/members/${operator.memberId}${query}`).set('authorization', owner.auth);

    expect(errorOf((await remove().expect(422)).body)).toMatchObject({ code: 'REPLACEMENT_NEEDED', details: { bookingIds: [booking.id] } });
    expect(errorOf((await remove(`?replacementMemberId=${admin.memberId}`).expect(422)).body)).toMatchObject({ code: 'REPLACEMENT_UNAVAILABLE', details: { bookingIds: [booking.id] } });
    expect(await prisma.providerMember.findUniqueOrThrow({ where: { id: operator.memberId } })).toMatchObject({ removedAt: null });
    expect(await holder(booking.id)).toBe(operator.memberId);

    await remove(`?replacementMemberId=${owner.memberId}`).expect(204);
    expect((await prisma.providerMember.findUniqueOrThrow({ where: { id: operator.memberId } })).removedAt).not.toBeNull();
    expect(await active(booking.id)).toEqual([{ memberId: owner.memberId }]);
    expect(await holder(booking.id)).toBe(owner.memberId);
    expect((await outbox('OperatorAssigned', { bookingId: booking.id })).at(-1)?.payload).toMatchObject({ reason: 'member_removed', previousMemberId: operator.memberId, memberId: owner.memberId });
  });

  it('TM-12c: a removal refused after the jobs moved (other bookings would have nobody) moves nothing', async () => {
    const { owner, operator, book } = await business();
    const booked = await book('10:00');
    await confirm(owner.auth, booked.id, { version: 0, memberId: operator.memberId }).expect(200);
    // Two Pending bookings at 13:00 need both people who take jobs.
    await book('13:00');
    await book('13:00');
    const removal = await http().delete(`/provider/team/members/${operator.memberId}?replacementMemberId=${owner.memberId}`).set('authorization', owner.auth).expect(422);
    expect(errorOf(removal.body).code).toBe('BOOKINGS_NEED_MEMBER');
    expect(await active(booked.id)).toEqual([{ memberId: operator.memberId }]);
    expect(await holder(booked.id)).toBe(operator.memberId);
    expect((await prisma.providerMember.findUniqueOrThrow({ where: { id: operator.memberId } })).removedAt).toBeNull();
  });

  it('TM-08a, TM-12c: no removal while on a job; no role change that leaves jobs with someone who no longer takes them', async () => {
    const { owner, operator, book } = await business();
    const booking = await book();
    await confirm(owner.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    const roleChange = await http().put(`/provider/team/members/${operator.memberId}/role`).set('authorization', owner.auth).send({ role: 'admin' });
    expect(errorOf(roleChange.body)).toMatchObject({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: [booking.id] } });
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'on_progress' } });
    const removal = await http().delete(`/provider/team/members/${operator.memberId}?replacementMemberId=${owner.memberId}`).set('authorization', owner.auth).expect(422);
    expect(errorOf(removal.body)).toMatchObject({ code: 'MEMBER_ON_JOB', details: { bookingIds: [booking.id] } });
  });

  it('TM-14: job lines in the activity log (at least once); a cancelled booking’s assignment ends', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book();
    await confirm(admin.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(200);
    await assign(admin.auth, booking.id, { version: 1, memberId: operator.memberId }).expect(200);
    const handlers = app.get(OutboxHandlers);
    const record = handlers.get('OperatorAssigned', 'providers.job-activity')!;
    for (const event of await outbox('OperatorAssigned', { bookingId: booking.id })) {
      await record(event);
      await record(event);
    }
    const log = (memberId: string) => http().get(`/provider/team/members/${memberId}/activity?filter=jobs`).set('authorization', owner.auth).expect(200);
    expect(MemberActivity.array().parse((await log(operator.memberId)).body)).toEqual([expect.objectContaining({ kind: 'job_assigned', category: 'job', bookingId: booking.id, actorId: admin.userId })]);
    expect(MemberActivity.array().parse((await log(owner.memberId)).body).map((l) => l.kind)).toEqual(['job_unassigned', 'job_assigned']);

    const end = handlers.get('BookingStatusChanged', 'dispatch.end-assignments')!;
    await end({ eventId: newId(), type: 'BookingStatusChanged', payload: { bookingId: booking.id, to: 'cancelled' }, occurredAt: new Date().toISOString() });
    expect(await active(booking.id)).toEqual([]);
    expect((await prisma.assignment.findFirstOrThrow({ where: { bookingId: booking.id, memberId: operator.memberId } })).endReason).toBe('booking_ended');
    expect((await prisma.assignment.findFirstOrThrow({ where: { bookingId: booking.id, memberId: owner.memberId } })).endReason).toBe('reassigned');
  });
});
