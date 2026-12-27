import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiError,
  CustomerBooking,
  CustomerBookingDetail,
  ProviderBusiness,
  PublicProviderProfile,
} from '@sernus/contracts';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { BookingStore } from '../src/modules/booking/application/booking-store.js';
import { SweepPendingBookingsUseCase } from '../src/modules/booking/application/booking-timers.use-case.js';
import {
  ACCOUNT_DELETION_CHECKS,
  type AccountDeletionChecks,
} from '../src/modules/identity/application/ports/account-deletion-checks.port.js';
import {
  USER_ACCOUNT_REPOSITORY,
  type UserAccountRepository,
} from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { RuleViolationError } from '../src/shared/domain/errors.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { QueueName } from '../src/shared/infrastructure/queues/queue-names.js';
import { drainSweep } from './support/sweeps.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Book Now (e2e, roadmap 6.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) =>
    new Date(`${date}T${time}:00+07:00`).toISOString();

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
    const user = aUser()
      .withId(newId())
      .withKind(kind)
      .withPhone(`+62816${digits}`)
      .verified()
      .build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  /** A live business in Bekasi, open 08:00–17:00 every day; only its Owner takes jobs (one at a time). */
  const liveBusiness = async (
    o: { durationKind?: 'hours' | 'full_day' } = {},
  ) => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse(
      (
        await http()
          .post('/provider/business')
          .set('authorization', owner.auth)
          .expect(201)
      ).body,
    );
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({
      where: { slug: 'ac' },
    });
    const bekasi = await prisma.area.findFirstOrThrow({
      where: { slug: 'bekasi' },
    });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: {
        name: `Book ${orgId.slice(-6)}`,
        status: 'live',
        submittedAt: now,
        approvedAt: now,
        categoryId: ac.id,
        address: 'Jl. Ahmad Yani 1, Bekasi',
        lat: -6.24,
        lng: 106.99,
        areas: { create: [{ areaId: bekasi.id }] },
      },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
        orgId,
        weekday,
        opensMinute: 8 * 60,
        closesMinute: 17 * 60,
      })),
    });
    const fullDay = o.durationKind === 'full_day';
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: {
        id: serviceId,
        orgId,
        serviceType: 'standard',
        title: 'AC cleaning',
        price: 150_000,
        durationKind: fullDay ? 'full_day' : 'hours',
        durationHours: fullDay ? null : 1,
        maxQuantity: 3,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    });
    return { orgId, owner, serviceId };
  };

  const typed = (o: Record<string, unknown> = {}) => ({
    address: 'Jl. Melati 12, Bekasi',
    details: 'Blue gate',
    ...PIN,
    ...o,
  });
  const book = (auth: string, body: Record<string, unknown>) =>
    http()
      .post('/bookings')
      .set('authorization', auth)
      .set('idempotency-key', newId())
      .send(body);

  it('BK-07, BK-12: books a free slot as Pending, holds it, saves the typed address and queues the timers', async () => {
    const { orgId, serviceId } = await liveBusiness();
    const ana = await account('customer');
    const start = at(day(3), '10:00');
    const res = await book(ana.auth, {
      services: [{ serviceId, quantity: 2 }],
      start,
      address: typed({ saveAs: { label: 'Home' } }),
      notes: 'Two split units',
    }).expect(201);
    const booking = CustomerBooking.parse(res.body);
    expect(booking).toMatchObject({
      type: 'standard',
      status: 'pending',
      providerOrgId: orgId,
      service: { id: serviceId, title: 'AC cleaning' },
      quantity: 2,
      unitPrice: 150_000,
      total: 300_000,
      startsAt: start,
      endsAt: new Date(Date.parse(start) + 2 * HOUR).toISOString(),
      allDay: false,
      address: {
        address: 'Jl. Melati 12, Bekasi',
        details: 'Blue gate',
        ...PIN,
      },
      notes: 'Two split units',
      confirmBy: new Date(Date.parse(start) - HOUR).toISOString(),
      addressSaved: true,
    });
    expect(booking.referenceNo).toMatch(/^SRN-\d{4}-\d{4,5}$/);
    expect(res.body).not.toHaveProperty('adminFee');
    expect(
      await prisma.slotHold.count({ where: { bookingId: booking.id } }),
    ).toBeGreaterThan(0);
    expect(
      await prisma.savedAddress.count({
        where: { userId: ana.userId, label: 'Home' },
      }),
    ).toBe(1);

    const created = await prisma.outboxEvent.findFirstOrThrow({
      where: {
        type: 'BookingCreated',
        payload: { path: ['bookingId'], equals: booking.id },
      },
    });
    const schedule = app
      .get(OutboxHandlers)
      .get('BookingCreated', 'booking.schedule-timers')!;
    const message = {
      eventId: created.id,
      type: created.type,
      payload: created.payload,
      occurredAt: created.occurredAt.toISOString(),
    };
    await schedule(message);
    await schedule(message); // at least once: a repeat adds nothing
    const queue = app.get<Queue>(getQueueToken(QueueName.BookingTimers));
    try {
      const cancelJob = await queue.getJob(`auto-cancel_${booking.id}`);
      expect(cancelJob?.name).toBe('auto-cancel');
      expect(cancelJob!.timestamp + cancelJob!.opts.delay!).toBeCloseTo(
        Date.parse(start) - HOUR,
        -4,
      );
      const reminders = (await queue.getDelayed()).filter(
        (j) => j.data.bookingId === booking.id && j.name === 'reminder',
      );
      expect(reminders.length).toBeGreaterThan(0);
      expect(new Set(reminders.map((j) => j.id)).size).toBe(reminders.length);
    } finally {
      for (const job of (await queue.getDelayed()).filter(
        (j) => j.data.bookingId === booking.id,
      ))
        await job.remove();
    }
  });

  it('several services in one visit (15.3): back to back, one line each, each one in use', async () => {
    const { orgId, owner, serviceId } = await liveBusiness();
    const freonId = newId();
    const now = new Date();
    await prisma.serviceListing.create({
      data: {
        id: freonId,
        orgId,
        serviceType: 'standard',
        title: 'AC freon refill',
        price: 250_000,
        durationKind: 'hours',
        durationHours: 2,
        maxQuantity: 5,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      },
    });
    const ana = await account('customer');
    const start = at(day(4), '09:00');
    const booking = CustomerBooking.parse(
      (
        await book(ana.auth, {
          services: [{ serviceId, quantity: 2 }, { serviceId: freonId }],
          start,
          address: typed(),
        }).expect(201)
      ).body,
    );
    expect(booking).toMatchObject({
      total: 550_000,
      service: { id: serviceId, title: 'AC cleaning' },
      endsAt: new Date(Date.parse(start) + 4 * HOUR).toISOString(),
    });
    expect(booking.services).toEqual([
      {
        id: serviceId,
        title: 'AC cleaning',
        quantity: 2,
        unitPrice: 150_000,
        hours: 1,
      },
      {
        id: freonId,
        title: 'AC freon refill',
        quantity: 1,
        unitPrice: 250_000,
        hours: 2,
      },
    ]);
    expect(
      await prisma.bookingServiceLine.findMany({
        where: { bookingId: booking.id },
        orderBy: { position: 'asc' },
        select: { position: true, listingId: true },
      }),
    ).toEqual([
      { position: 0, listingId: serviceId },
      { position: 1, listingId: freonId },
    ]);
    const detail = CustomerBookingDetail.parse(
      (
        await http()
          .get(`/bookings/${booking.id}`)
          .set('authorization', ana.auth)
          .expect(200)
      ).body,
    );
    expect(detail.services).toEqual(booking.services);
    // The second service is in use too: it can't be deleted while the booking is going.
    expect(
      errorOf(
        (
          await http()
            .delete(`/provider/services/${freonId}`)
            .set('authorization', owner.auth)
            .expect(422)
        ).body,
      ).code,
    ).toBe('SERVICE_IN_USE');
    // A service of another business is refused, naming it.
    const other = await liveBusiness();
    const refused = errorOf(
      (
        await book((await account('customer')).auth, {
          services: [{ serviceId }, { serviceId: other.serviceId }],
          start: at(day(5), '09:00'),
          address: typed(),
        }).expect(422)
      ).body,
    );
    expect(refused).toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
      details: { serviceId: other.serviceId },
    });
  });

  it('BK-21: a slot just taken is refused; two customers racing for it get one booking', async () => {
    const { serviceId } = await liveBusiness();
    const [ana, budi, citra] = await Promise.all([
      account('customer'),
      account('customer'),
      account('customer'),
    ]);
    const start = at(day(4), '09:00');
    await book(ana.auth, {
      services: [{ serviceId }],
      start,
      address: typed(),
    }).expect(201);
    expect(
      errorOf(
        (
          await book(budi.auth, {
            services: [{ serviceId }],
            start,
            address: typed(),
          }).expect(422)
        ).body,
      ).code,
    ).toBe('SLOT_TAKEN');

    const later = at(day(4), '13:00');
    const results = await Promise.all([
      book(budi.auth, {
        services: [{ serviceId }],
        start: later,
        address: typed(),
      }),
      book(citra.auth, {
        services: [{ serviceId }],
        start: later,
        address: typed(),
      }),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 422,
    ]);
    expect(errorOf(results.find((r) => r.status === 422)!.body).code).toBe(
      'SLOT_TAKEN',
    );
  });

  it('BK-27: a full-day service starts at that day’s opening; a time outside the slot grid is not offered', async () => {
    const { serviceId } = await liveBusiness({ durationKind: 'full_day' });
    const ana = await account('customer');
    const date = day(5);
    const booking = CustomerBooking.parse(
      (
        await book(ana.auth, {
          services: [{ serviceId }],
          date,
          address: typed(),
        }).expect(201)
      ).body,
    );
    expect(booking).toMatchObject({
      allDay: true,
      startsAt: at(date, '08:00'),
      endsAt: at(date, '17:00'),
    });

    const hourly = await liveBusiness();
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId: hourly.serviceId }],
            start: at(date, '10:30'),
            address: typed(),
          }).expect(422)
        ).body,
      ).code,
    ).toBe('SLOT_NOT_OFFERED');
  });

  it('DS-07, CA-19, BK-29: one ongoing service per business: refused with its id, shown on the profile, blocks deletes', async () => {
    const { orgId, owner, serviceId } = await liveBusiness();
    const ana = await account('customer');
    const first = CustomerBooking.parse(
      (
        await book(ana.auth, {
          services: [{ serviceId }],
          start: at(day(6), '10:00'),
          address: typed(),
        }).expect(201)
      ).body,
    );
    const refused = errorOf(
      (
        await book(ana.auth, {
          services: [{ serviceId }],
          start: at(day(7), '10:00'),
          address: typed(),
        }).expect(422)
      ).body,
    );
    expect(refused).toMatchObject({
      code: 'ONGOING_SERVICE',
      details: { bookingId: first.id },
    });

    // The index catches a booking that got past the check (two tabs at once).
    const store = app.get(BookingStore);
    const sneaky = store.create({
      id: newId(),
      customerId: ana.userId,
      orgId,
      services: [
        {
          listingId: serviceId,
          title: 'AC cleaning',
          quantity: 1,
          unitPrice: 150_000,
          hours: 1,
        },
      ],
      startsAt: new Date(at(day(8), '10:00')),
      endsAt: new Date(at(day(8), '11:00')),
      allDay: false,
      address: typed(),
      now: new Date(),
    });
    await expect(sneaky).rejects.toBeInstanceOf(RuleViolationError);
    await expect(sneaky).rejects.toMatchObject({
      code: 'ONGOING_SERVICE',
      details: { bookingId: first.id },
    });

    const profile = PublicProviderProfile.parse(
      (
        await http()
          .get(`/providers/${orgId}`)
          .set('authorization', ana.auth)
          .expect(200)
      ).body,
    );
    expect(profile.ongoing).toMatchObject({
      bookingId: first.id,
      type: 'standard',
      status: 'pending',
      allDay: false,
    });
    const guest = PublicProviderProfile.parse(
      (await http().get(`/providers/${orgId}`).expect(200)).body,
    );
    expect(guest.ongoing).toBeNull();

    expect(
      await app
        .get<AccountDeletionChecks>(ACCOUNT_DELETION_CHECKS)
        .blockerFor({ userId: ana.userId, kind: 'customer' }),
    ).toBe('ongoing_service');
    expect(
      errorOf(
        (
          await http()
            .delete(`/provider/services/${serviceId}`)
            .set('authorization', owner.auth)
            .expect(422)
        ).body,
      ).code,
    ).toBe('SERVICE_IN_USE');
  });

  it('BK-24, BK-25: an address outside the business’s areas, a paused service and too many units are refused', async () => {
    const { serviceId } = await liveBusiness();
    const ana = await account('customer');
    const start = at(day(9), '10:00');
    const surabaya = typed({
      address: 'Jl. Pemuda 1, Surabaya',
      lat: -7.2575,
      lng: 112.7521,
    });
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId }],
            start,
            address: surabaya,
          }).expect(422)
        ).body,
      ).code,
    ).toBe('OUT_OF_AREA');
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId, quantity: 4 }],
            start,
            address: typed(),
          }).expect(422)
        ).body,
      ),
    ).toMatchObject({ code: 'QUANTITY_TOO_HIGH', details: { max: 3 } });
    await prisma.serviceListing.update({
      where: { id: serviceId },
      data: { status: 'paused' },
    });
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId }],
            start,
            address: typed(),
          }).expect(422)
        ).body,
      ).code,
    ).toBe('SERVICE_UNAVAILABLE');
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId: newId() }],
            start,
            address: typed(),
          }).expect(404)
        ).body,
      ).code,
    ).toBe('NOT_FOUND');
    expect(
      await prisma.slotHold.count({
        where: {
          orgId: (
            await prisma.serviceListing.findUniqueOrThrow({
              where: { id: serviceId },
            })
          ).orgId,
        },
      }),
    ).toBe(0);
  });

  it('BK-26: only customers book; the photo must be the customer’s own booking photo, and it attaches to the booking', async () => {
    const { serviceId } = await liveBusiness();
    const [ana, budi, staff] = await Promise.all([
      account('customer'),
      account('customer'),
      account('staff'),
    ]);
    expect(
      errorOf(
        (
          await book(staff.auth, {
            services: [{ serviceId }],
            start: at(day(10), '10:00'),
            address: typed(),
          }).expect(403)
        ).body,
      ).code,
    ).toBe('FORBIDDEN');

    const photo = async (ownerId: string) => {
      const id = newId();
      await prisma.mediaFile.create({
        data: {
          id,
          ownerId,
          purpose: 'booking_photo',
          status: 'ready',
          contentType: 'image/jpeg',
          size: 1000,
          objectKey: `media/${id}`,
          createdAt: new Date(),
          confirmedAt: new Date(),
          readyAt: new Date(),
        },
      });
      return id;
    };
    const budis = await photo(budi.userId);
    expect(
      errorOf(
        (
          await book(ana.auth, {
            services: [{ serviceId }],
            start: at(day(10), '10:00'),
            address: typed(),
            photoMediaId: budis,
          }).expect(422)
        ).body,
      ).code,
    ).toBe('PHOTO_INVALID');
    expect(
      await prisma.slotHold.count({
        where: {
          orgId: (
            await prisma.serviceListing.findUniqueOrThrow({
              where: { id: serviceId },
            })
          ).orgId,
        },
      }),
    ).toBe(0);

    const anas = await photo(ana.userId);
    const booking = CustomerBooking.parse(
      (
        await book(ana.auth, {
          services: [{ serviceId }],
          start: at(day(10), '10:00'),
          address: typed(),
          photoMediaId: anas,
        }).expect(201)
      ).body,
    );
    expect(booking.photoMediaId).toBe(anas);
    expect(
      await prisma.mediaFile.findUniqueOrThrow({ where: { id: anas } }),
    ).toMatchObject({ subjectType: 'booking', subjectId: booking.id });
  });

  it('LC-02: the safety sweep cancels a Pending booking past its time and frees the slot', async () => {
    const { serviceId } = await liveBusiness();
    const ana = await account('customer');
    const booking = CustomerBooking.parse(
      (
        await book(ana.auth, {
          services: [{ serviceId }],
          start: at(day(11), '10:00'),
          address: typed(),
        }).expect(201)
      ).body,
    );
    // As if the auto-cancel job was lost and the start is now 30 minutes away.
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        scheduledAt: new Date(Date.now() + 30 * 60_000),
        endsAt: new Date(Date.now() + 90 * 60_000),
      },
    });
    expect(
      await drainSweep(() => app.get(SweepPendingBookingsUseCase).execute()),
    ).toBeGreaterThanOrEqual(1);
    expect(
      (await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }))
        .status,
    ).toBe('cancelled');
    expect(
      await prisma.bookingStatusHistory.findFirst({
        where: { bookingId: booking.id, to: 'cancelled' },
      }),
    ).toMatchObject({ actorKind: 'system', actorId: null });
    expect(
      await prisma.slotHold.count({
        where: { bookingId: booking.id, releasedAt: null },
      }),
    ).toBe(0);
    // The slot is free again for someone else.
    const budi = await account('customer');
    await book(budi.auth, {
      services: [{ serviceId }],
      start: at(day(11), '10:00'),
      address: typed(),
    }).expect(201);
  });
});
