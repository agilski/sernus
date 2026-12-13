import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, ProviderAvailability, ProviderBusiness } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { SlotHolds } from '../src/modules/scheduling/application/slot-holds.service.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../src/shared/application/unit-of-work.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Bookings don't exist until Phase 6,
// so these call SlotHolds directly with made-up booking ids, as booking creation will.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const ZONE = 'Asia/Jakarta';

describe('Slot holds (e2e, roadmap 5.4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let holds: SlotHolds;
  let uow: UnitOfWork;
  const http = () => request(app.getHttpServer());
  const tag = `zh${Math.random().toString(36).slice(2, 8)}`;
  const today = () => localDate(new Date(), ZONE);
  const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    holds = app.get(SlotHolds);
    uow = app.get<UnitOfWork>(UNIT_OF_WORK);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  /**
   * A live business opened by its Owner (who takes jobs from the start), open 08:00–17:00 every
   * day, with one standard service. Setup and review have their own e2e specs.
   */
  const liveBusiness = async (name: string, status: 'live' | 'draft' = 'live') => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: {
        name: `${tag} ${name}`,
        status,
        submittedAt: status === 'live' ? now : null,
        approvedAt: status === 'live' ? now : null,
        categoryId: ac.id,
        address: 'Jl. Ahmad Yani 1, Bekasi',
        lat: -6.24,
        lng: 106.99,
        areas: { create: [{ areaId: bekasi.id }] },
      },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    await prisma.serviceListing.create({
      data: { id: newId(), orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    return { orgId, owner };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account();
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const times = async (orgId: string, from: string, hours = 1) =>
    ProviderAvailability.parse((await http().get(`/providers/${orgId}/availability`).query({ from, days: '1', hours: String(hours) }).expect(200)).body).days[0]!.slots.map((s) => s.time);
  const outbox = (bookingId: string) =>
    prisma.outboxEvent.findMany({ where: { type: { in: ['SlotHeld', 'SlotReleased'] }, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { occurredAt: 'asc' } });

  it('a hold takes the only person: its hour and the travel hours go; releasing gives them back', async () => {
    const { orgId } = await liveBusiness('Hold AC');
    const day = addDays(today(), 3);
    const before = await times(orgId, day);
    expect(before).toHaveLength(9);
    const bookingId = newId();
    expect(await holds.hold({ bookingId, orgId, start: at(day, '10:00'), hours: 2 })).toBe('held');
    expect(await times(orgId, day)).toEqual(['08:00', '13:00', '14:00', '15:00', '16:00']);
    expect(await holds.hold({ bookingId: newId(), orgId, start: at(day, '11:00'), hours: 1 })).toBe('taken');

    expect(await holds.release(bookingId, 'declined')).toBe(true);
    expect(await holds.release(bookingId, 'declined')).toBe(false);
    expect(await times(orgId, day)).toEqual(before);
    expect((await outbox(bookingId)).map((e) => e.type)).toEqual(['SlotHeld', 'SlotReleased']);
  });

  it('two customers racing for the last free person: exactly one gets it', async () => {
    const { orgId } = await liveBusiness('Race AC');
    const day = addDays(today(), 4);
    const results = await Promise.all(Array.from({ length: 6 }, () => holds.hold({ bookingId: newId(), orgId, start: at(day, '09:00'), hours: 1 })));
    expect(results.filter((r) => r === 'held')).toHaveLength(1);
    expect(results.filter((r) => r === 'taken')).toHaveLength(5);
    expect(await prisma.slotHold.count({ where: { orgId, releasedAt: null } })).toBe(1);
  });

  it('with a second member who takes jobs, two bookings fit the same hour, the third doesn’t', async () => {
    const { orgId } = await liveBusiness('Pair AC');
    await member(orgId, 'operator');
    const day = addDays(today(), 5);
    const results = await Promise.all(Array.from({ length: 3 }, () => holds.hold({ bookingId: newId(), orgId, start: at(day, '09:00'), hours: 1 })));
    expect(results.toSorted()).toEqual(['held', 'held', 'taken']);
  });

  it('a hold commits or rolls back with the caller’s transaction (booking creation in 6.2)', async () => {
    const { orgId } = await liveBusiness('Atomic AC');
    const day = addDays(today(), 6);
    const bookingId = newId();
    await expect(
      uow.run(async () => {
        expect(await holds.hold({ bookingId, orgId, start: at(day, '09:00'), hours: 1 })).toBe('held');
        throw new Error('booking insert failed');
      }),
    ).rejects.toThrow('booking insert failed');
    expect(await prisma.slotHold.count({ where: { bookingId } })).toBe(0);
    expect(await outbox(bookingId)).toEqual([]);
    expect(await times(orgId, day)).toHaveLength(9);
  });

  it('the booking form asks for a booking’s length (1–24 hours)', async () => {
    const { orgId } = await liveBusiness('Length AC');
    const day = addDays(today(), 7);
    await holds.hold({ bookingId: newId(), orgId, start: at(day, '14:00'), hours: 1 });
    expect(await times(orgId, day, 3)).toEqual(['08:00', '09:00', '10:00', '16:00']);
    expect(errorCode((await http().get(`/providers/${orgId}/availability`).query({ hours: '25' }).expect(400)).body)).toBe('VALIDATION_FAILED');
  });

  it('a held booking blocks team changes that would leave it with nobody (decided 2026-12-13)', async () => {
    const { orgId, owner } = await liveBusiness('Guard AC');
    const day = addDays(today(), 8);
    const bookingId = newId();
    expect(await holds.hold({ bookingId, orgId, start: at(day, '09:00'), hours: 1 })).toBe('held');
    const ownerMember = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });

    const off = await http().put(`/provider/team/members/${ownerMember.id}/takes-jobs`).set('authorization', owner.auth).send({ takesJobs: false }).expect(422);
    expect(ApiError.parse(off.body).error).toMatchObject({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: [bookingId] } });
    const leave = await http().post('/provider/days-off').set('authorization', owner.auth).send({ dates: [day] }).expect(422);
    expect(errorCode(leave.body)).toBe('BOOKINGS_NEED_MEMBER');
    expect(await http().post('/provider/days-off').set('authorization', owner.auth).send({ dates: [addDays(day, 1)] }).expect(201)).toBeTruthy();

    // A second person who takes jobs can take the booking: the Owner may step back now.
    await member(orgId, 'operator');
    await http().put(`/provider/team/members/${ownerMember.id}/takes-jobs`).set('authorization', owner.auth).send({ takesJobs: false }).expect(204);
  });
});

