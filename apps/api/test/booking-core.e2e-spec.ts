import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { BookingStore } from '../src/modules/booking/application/booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from '../src/modules/booking/application/ports/booking.repository.js';
import { Booking, type BookingActor } from '../src/modules/booking/domain/booking.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../src/shared/application/unit-of-work.js';
import { ConflictError } from '../src/shared/domain/errors.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Booking endpoints come with 6.2–6.7,
// so these drive BookingStore and the repository directly, as the use cases will.
// Every booking this suite makes is real, so the month's counter equals its bookings.

describe('Booking core (e2e, roadmap 6.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let store: BookingStore;
  let repo: BookingRepository;
  let uow: UnitOfWork;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    store = app.get(BookingStore);
    repo = app.get<BookingRepository>(BOOKING_REPOSITORY);
    uow = app.get<UnitOfWork>(UNIT_OF_WORK);
  });

  afterAll(async () => {
    await app.close();
  });

  const staff = async (name: string) => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62816${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    await prisma.$executeRaw`UPDATE identity.users SET name = ${name} WHERE id = ${user.id}::uuid`;
    return user.id;
  };

  const newBooking = (orgId = newId()) => {
    const startsAt = new Date(Date.now() + 3 * 86_400_000);
    return {
      id: newId(),
      customerId: newId(),
      orgId,
      services: [{ listingId: newId(), title: 'AC cleaning', quantity: 2, unitPrice: 600_000_000, hours: 1 }],
      startsAt,
      endsAt: new Date(startsAt.getTime() + 2 * 3_600_000),
      allDay: false,
      address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
      now: new Date(),
    };
  };

  it('a new booking is saved Pending with its fee snapshot, a history line and two events (no reason text)', async () => {
    const booking = await store.create(newBooking());
    const { id, referenceNo } = booking.snapshot();
    expect(referenceNo).toMatch(/^SRN-\d{4}-\d{4,5}$/);

    const row = await prisma.booking.findUniqueOrThrow({ where: { id } });
    // 2 × Rp 600 million: past a 32-bit integer.
    expect(row).toMatchObject({ status: 'pending', version: 0, total: 1_200_000_000n, adminFee: 5_000, adminFeeWaived: true });
    const history = await prisma.bookingStatusHistory.findMany({ where: { bookingId: id } });
    expect(history).toMatchObject([{ from: null, to: 'pending', actorKind: 'customer', reason: null }]);
    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['bookingId'], equals: id } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type).sort()).toEqual(['BookingCreated', 'BookingStatusChanged']);

    const loaded = await repo.get(id);
    expect(loaded!.snapshot()).toEqual({ ...booking.snapshot(), version: 0 });
  });

  it('a change bumps the version and writes its history row with the reason', async () => {
    const { id } = (await store.create(newBooking())).snapshot();
    const booking = (await repo.get(id))!;
    booking.cancel({ actor: { kind: 'customer', userId: booking.snapshot().customerId }, now: new Date(), reason: { code: 'changed_plans', note: 'Plans changed' } });
    await store.save(booking);

    expect(await prisma.booking.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'cancelled', version: 1 });
    const history = await prisma.bookingStatusHistory.findMany({ where: { bookingId: id }, orderBy: { at: 'asc' } });
    expect(history.map((h) => [h.from, h.to, h.reason, h.reasonCode])).toEqual([
      [null, 'pending', null, null],
      ['pending', 'cancelled', 'Plans changed', 'changed_plans'],
    ]);
    const events = await prisma.outboxEvent.findMany({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: id } } });
    expect(events.map((e) => JSON.stringify(e.payload)).join()).not.toContain('Plans changed');
  });

  it('two confirms of the same version race: one wins, the other is a 409 naming the winner', async () => {
    const orgId = newId();
    const { id } = (await store.create(newBooking(orgId))).snapshot();
    const rina = await staff('Rina');
    const budi = await staff('Budi');
    const actor = (userId: string): BookingActor => ({ kind: 'member', userId, orgId, role: 'admin', assigned: false });

    const [a, b] = [(await repo.get(id))!, (await repo.get(id))!];
    a.confirm({ actor: actor(rina), now: new Date() });
    b.confirm({ actor: actor(budi), now: new Date() });
    const results = await Promise.allSettled([store.save(a), store.save(b)]);

    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0]).toBeInstanceOf(ConflictError);
    const winner = results[0]!.status === 'fulfilled' ? 'Rina' : 'Budi';
    expect((lost[0] as ConflictError).details).toEqual({ changedBy: { name: winner } });

    expect(await prisma.booking.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'booked', version: 1 });
    expect(await prisma.bookingStatusHistory.count({ where: { bookingId: id } })).toBe(2);
    expect(await prisma.outboxEvent.count({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: id } } })).toBe(2);
  });

  const numberOf = (b: Booking) => Number(b.snapshot().referenceNo.split('-')[2]);

  it('references count up within the month, with no gap after a booking that was rolled back', async () => {
    const first = await store.create(newBooking());
    await expect(
      uow.run(async () => {
        await store.create(newBooking());
        throw new Error('slot taken');
      }),
    ).rejects.toThrow('slot taken');
    const next = await store.create(newBooking());

    expect(first.snapshot().referenceNo.slice(0, 9)).toBe(next.snapshot().referenceNo.slice(0, 9));
    // The rolled-back booking's number was given back: the month's counter equals its bookings.
    expect(numberOf(next)).toBeGreaterThan(numberOf(first));
    const month = first.snapshot().referenceNo.slice(4, 8);
    const counter = await prisma.referenceCounter.findUniqueOrThrow({ where: { month } });
    expect(counter.last).toBeGreaterThanOrEqual(numberOf(next));
    expect(await prisma.booking.count({ where: { referenceNo: { startsWith: `SRN-${month}-` } } })).toBe(counter.last);
  });

  it('bookings made at the same moment get different numbers', async () => {
    const made = await Promise.all(Array.from({ length: 6 }, () => store.create(newBooking())));
    const numbers = made.map(numberOf).sort((a, b) => a - b);
    expect(new Set(numbers).size).toBe(6);
  });

  it('a booking with history cannot be deleted', async () => {
    const { id } = (await store.create(newBooking())).snapshot();
    await expect(prisma.booking.delete({ where: { id } })).rejects.toThrow();
  });
});
