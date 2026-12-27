import { beforeEach, describe, expect, it } from 'vitest';
import type { CreateBookingRequest } from '@sernus/contracts';
import {
  aService,
  FakeBookingCustomers,
  FakeBookingPhotos,
  FakeBookingProviders,
  FakeBookingServices,
  FakeBookingSlots,
  FakeReferenceCounter,
  InMemoryBookings,
  waivedFee,
} from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { CreateBookingUseCase } from './create-booking.use-case.js';

const now = new Date('2026-12-13T03:00:00Z'); // 10:00 WIB
const start = new Date('2026-12-20T03:00:00Z');
const customer = { userId: '0190a000-0000-7000-8000-000000000c01', kind: 'customer' as const, sessionId: 's1' };
const SAVED = '0190a000-0000-7000-8000-0000000000e1';
const PHOTO = '0190a000-0000-7000-8000-0000000000f1';

let bookings: InMemoryBookings;
let services: FakeBookingServices;
let providers: FakeBookingProviders;
let customers: FakeBookingCustomers;
let slots: FakeBookingSlots;
let photos: FakeBookingPhotos;
let uow: FakeUnitOfWork;
let book: CreateBookingUseCase;

beforeEach(() => {
  bookings = new InMemoryBookings();
  services = new FakeBookingServices();
  services.services.set(aService().id, aService());
  providers = new FakeBookingProviders();
  customers = new FakeBookingCustomers();
  customers.addresses.set(SAVED, { userId: customer.userId, address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 });
  slots = new FakeBookingSlots();
  photos = new FakeBookingPhotos();
  uow = new FakeUnitOfWork();
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  book = new CreateBookingUseCase(store, bookings, services, providers, customers, slots, photos, uow, { now: () => now });
});

const FREON = '0190a000-0000-7000-8000-0000000000d2';
const units = (quantity: number) => [{ serviceId: aService().id, quantity }];
const request = (o: Partial<CreateBookingRequest> = {}): CreateBookingRequest => ({
  services: units(1),
  start: start.toISOString(),
  address: { savedAddressId: SAVED },
  ...o,
});

/** The refusal's details, with SERVICE_UNAVAILABLE's code alongside (its details name the service). */
const detailsOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code === 'SERVICE_UNAVAILABLE' ? { code: e.code, ...e.details } : e.details;
    throw e;
  }
  return 'no error';
};

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof NotFoundError) return 'NOT_FOUND';
    if (e instanceof ForbiddenError) return e.code;
    throw e;
  }
  return 'no error';
};

describe('Book Now', () => {
  it('makes a Pending booking for the slot, holding its whole span (quantity × hours)', async () => {
    const made = await book.execute(customer, request({ services: units(2), notes: 'Two split units' }));
    expect(made).toMatchObject({
      referenceNo: 'SRN-2612-0001',
      status: 'pending',
      service: { id: aService().id, title: 'AC cleaning' },
      quantity: 2,
      unitPrice: 150_000,
      services: [{ id: aService().id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
      total: 300_000,
      startsAt: start.toISOString(),
      endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
      allDay: false,
      address: { address: 'Jl. Melati 12, Bekasi', details: null, lat: -6.24, lng: 106.99 },
      notes: 'Two split units',
      confirmBy: new Date(start.getTime() - 3_600_000).toISOString(),
      addressSaved: null,
    });
    expect(made).not.toHaveProperty('adminFee');
    expect(slots.held).toEqual([{ bookingId: made.id, orgId: aService().orgId, time: { start, hours: 2 } }]);
    expect(uow.runs).toBeGreaterThanOrEqual(1);
  });

  it('a full-day service books the date from its opening to its closing', async () => {
    services.services.set(aService().id, aService({ durationKind: 'full_day', durationHours: null, maxQuantity: 1 }));
    slots.opening = { opens: new Date('2026-12-20T01:00:00Z'), closes: new Date('2026-12-20T10:00:00Z') };
    const made = await book.execute(customer, request({ start: undefined, date: '2026-12-20' }));
    expect(made).toMatchObject({ allDay: true, startsAt: '2026-12-20T01:00:00.000Z', endsAt: '2026-12-20T10:00:00.000Z', confirmBy: '2026-12-20T00:00:00.000Z' });
    expect(slots.held[0]!.time).toEqual({ date: '2026-12-20', allDay: true });
  });

  it('a full-day date the business is closed is not offered', async () => {
    services.services.set(aService().id, aService({ durationKind: 'full_day', durationHours: null }));
    expect(await codeOf(book.execute(customer, request({ start: undefined, date: '2026-12-20' })))).toBe('SLOT_NOT_OFFERED');
  });

  it('the wrong kind of time for the service is refused', async () => {
    expect(await codeOf(book.execute(customer, request({ start: undefined, date: '2026-12-20' })))).toBe('SERVICE_UNAVAILABLE');
    services.services.set(aService().id, aService({ durationKind: 'full_day', durationHours: null }));
    expect(await codeOf(book.execute(customer, request()))).toBe('SERVICE_UNAVAILABLE');
  });

  it('a taken time is "This time was just taken"; a time not offered is refused; nothing is saved', async () => {
    slots.verdict = 'taken';
    expect(await codeOf(book.execute(customer, request()))).toBe('SLOT_TAKEN');
    slots.verdict = 'not_offered';
    expect(await codeOf(book.execute(customer, request()))).toBe('SLOT_NOT_OFFERED');
    expect(bookings.rows.size).toBe(0);
  });

  it('a paused, quote or deleted service is refused', async () => {
    services.services.set(aService().id, aService({ active: false }));
    expect(await codeOf(book.execute(customer, request()))).toBe('SERVICE_UNAVAILABLE');
    services.services.set(aService().id, aService({ type: 'quote', unitPrice: null }));
    expect(await codeOf(book.execute(customer, request()))).toBe('SERVICE_UNAVAILABLE');
    services.services.clear();
    expect(await codeOf(book.execute(customer, request()))).toBe('NOT_FOUND');
  });

  it('more units than the service allows is refused (BK-13)', async () => {
    services.services.set(aService().id, aService({ maxQuantity: 3 }));
    expect(await codeOf(book.execute(customer, request({ services: units(4) })))).toBe('QUANTITY_TOO_HIGH');
    expect(await detailsOf(book.execute(customer, request({ services: units(4) })))).toEqual({ serviceId: aService().id, max: 3 });
    expect(await codeOf(book.execute(customer, request({ services: units(3) })))).toBe('no error');
  });

  describe('several services in one visit (decided 2026-12-23)', () => {
    beforeEach(() => {
      services.services.set(FREON, aService({ id: FREON, title: 'AC freon refill', unitPrice: 250_000, durationHours: 2, maxQuantity: 5 }));
    });

    it('books them back to back: the total adds up and the hold covers every hour', async () => {
      const made = await book.execute(customer, request({ services: [{ serviceId: aService().id, quantity: 2 }, { serviceId: FREON, quantity: 1 }] }));
      expect(made.services).toEqual([
        { id: aService().id, title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 },
        { id: FREON, title: 'AC freon refill', quantity: 1, unitPrice: 250_000, hours: 2 },
      ]);
      expect(made).toMatchObject({ total: 550_000, service: { id: aService().id, title: 'AC cleaning' }, endsAt: new Date(start.getTime() + 4 * 3_600_000).toISOString() });
      expect(slots.held[0]!.time).toEqual({ start, hours: 4 });
    });

    it('names the service that can’t be booked: paused, a quote service or another provider’s', async () => {
      for (const bad of [aService({ id: FREON, active: false }), aService({ id: FREON, type: 'quote', unitPrice: null }), aService({ id: FREON, orgId: '0190a000-0000-7000-8000-0000000000bb' })]) {
        services.services.set(FREON, bad);
        const p = book.execute(customer, request({ services: [...units(1), { serviceId: FREON, quantity: 1 }] }));
        expect(await detailsOf(p)).toEqual({ code: 'SERVICE_UNAVAILABLE', serviceId: FREON });
      }
      expect(bookings.rows.size).toBe(0);
    });

    it('an unknown second service is not found', async () => {
      expect(await codeOf(book.execute(customer, request({ services: [...units(1), { serviceId: '0190a000-0000-7000-8000-0000000000d9', quantity: 1 }] })))).toBe('NOT_FOUND');
    });

    it('a full-day service doesn’t mix with services by the hour', async () => {
      services.services.set(FREON, aService({ id: FREON, durationKind: 'full_day', durationHours: null }));
      expect(await codeOf(book.execute(customer, request({ services: [...units(1), { serviceId: FREON, quantity: 1 }] })))).toBe('SERVICE_UNAVAILABLE');
      // The other way round, with a date: the day isn't booked with an hourly service in it.
      slots.opening = { opens: new Date('2026-12-20T01:00:00Z'), closes: new Date('2026-12-20T10:00:00Z') };
      const dayFirst = book.execute(customer, request({ start: undefined, date: '2026-12-20', services: [{ serviceId: FREON, quantity: 1 }, ...units(1)] }));
      expect(await detailsOf(dayFirst)).toEqual({ code: 'SERVICE_UNAVAILABLE', serviceId: aService().id });
    });

    it('full-day services share the one day', async () => {
      services.services.set(aService().id, aService({ durationKind: 'full_day', durationHours: null }));
      services.services.set(FREON, aService({ id: FREON, title: 'AC freon refill', durationKind: 'full_day', durationHours: null }));
      slots.opening = { opens: new Date('2026-12-20T01:00:00Z'), closes: new Date('2026-12-20T10:00:00Z') };
      const made = await book.execute(customer, request({ start: undefined, date: '2026-12-20', services: [...units(1), { serviceId: FREON, quantity: 1 }] }));
      expect(made.services.map((l) => l.hours)).toEqual([null, null]);
      expect(slots.held[0]!.time).toEqual({ date: '2026-12-20', allDay: true });
    });
  });

  it('a provider that is not live is not found; an address outside its area is refused', async () => {
    providers.live = false;
    expect(await codeOf(book.execute(customer, request()))).toBe('NOT_FOUND');
    providers.live = true;
    providers.serves = false;
    expect(await codeOf(book.execute(customer, request()))).toBe('OUT_OF_AREA');
  });

  it('a business whose bookings are paused for an unpaid statement takes no booking (13.2)', async () => {
    providers.paused = true;
    expect(await codeOf(book.execute(customer, request()))).toBe('BOOKINGS_PAUSED');
  });

  it("someone else's or a removed saved address is not found", async () => {
    customers.addresses.set(SAVED, { userId: 'someone-else', address: 'x', lat: 0, lng: 0 });
    expect(await codeOf(book.execute(customer, request()))).toBe('NOT_FOUND');
  });

  it('one ongoing service per customer and provider: the second names the first', async () => {
    const first = await book.execute(customer, request());
    const error = await book.execute(customer, request()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuleViolationError);
    expect((error as RuleViolationError).code).toBe('ONGOING_SERVICE');
    expect((error as RuleViolationError).details).toEqual({ bookingId: first.id });
  });

  it('a banned customer cannot book', async () => {
    customers.banned.add(customer.userId);
    expect(await codeOf(book.execute(customer, request()))).toBe('CUSTOMER_BANNED');
  });

  it('a new address with its pin is used and saved for next time after the booking is made', async () => {
    const made = await book.execute(customer, request({ address: { address: 'Jl. Kenanga 3', details: 'Blue gate', lat: -6.25, lng: 107.0, saveAs: { label: 'Office' } } }));
    expect(made.address).toEqual({ address: 'Jl. Kenanga 3', details: 'Blue gate', lat: -6.25, lng: 107.0 });
    expect(made.addressSaved).toBe(true);
    expect(customers.saved).toEqual([{ userId: customer.userId, label: 'Office', address: 'Jl. Kenanga 3' }]);
  });

  it('a full address book still makes the booking, with addressSaved false', async () => {
    customers.bookFull = true;
    const made = await book.execute(customer, request({ address: { address: 'Jl. Kenanga 3', lat: -6.25, lng: 107.0, saveAs: { label: 'Office' } } }));
    expect(made.status).toBe('pending');
    expect(made.addressSaved).toBe(false);
  });

  it('the photo is attached to the booking; a photo that is not theirs refuses the booking', async () => {
    photos.valid.add(PHOTO);
    const made = await book.execute(customer, request({ photoMediaId: PHOTO }));
    expect(made.photoMediaId).toBe(PHOTO);
    expect(photos.attached).toEqual([{ mediaId: PHOTO, by: customer.userId, bookingId: made.id }]);

    const other = await codeOf(book.execute({ ...customer, userId: '0190a000-0000-7000-8000-000000000c02' }, request({ photoMediaId: '0190a000-0000-7000-8000-0000000000f2', address: { address: 'Jl. Kenanga 3', lat: -6.25, lng: 107.0 } })));
    expect(other).toBe('PHOTO_INVALID');
  });
});
