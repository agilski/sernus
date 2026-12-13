import type { BookingRepository, LastChange } from '../../src/modules/booking/application/ports/booking.repository.js';
import type { AdminFeePolicy, ReferenceCounter } from '../../src/modules/booking/application/ports/booking-support.port.js';
import type {
  BookableService,
  BookingCustomers,
  BookingPhotos,
  BookingProviders,
  BookingServices,
  BookingSlots,
  HoldTime,
} from '../../src/modules/booking/application/ports/booking-sources.port.js';
import type { BookingTimerKind, BookingTimerQueue } from '../../src/modules/booking/application/ports/booking-timers.port.js';
import { Booking } from '../../src/modules/booking/domain/booking.js';
import { RuleViolationError } from '../../src/shared/domain/errors.js';

const ONGOING = new Set(['quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished']);

/** Bookings in memory, with the one-ongoing-service index the table has. */
export class InMemoryBookings implements BookingRepository {
  rows = new Map<string, Booking>();
  stale = false;
  announced: { type: string; payload: unknown }[] = [];

  async announce(booking: Booking) {
    this.announced.push(...booking.pullEvents().map((e) => ({ type: e.type, payload: e.payload })));
  }

  async create(booking: Booking) {
    const b = booking.snapshot();
    if ([...this.rows.values()].some((r) => r.snapshot().customerId === b.customerId && r.snapshot().orgId === b.orgId && ONGOING.has(r.snapshot().status))) {
      throw new RuleViolationError('ONGOING_SERVICE', 'An ongoing service exists');
    }
    this.rows.set(b.id, Booking.restore(b));
    booking.pullEvents();
    booking.pullHistory();
  }

  async save(booking: Booking) {
    if (this.stale) return false;
    const b = booking.snapshot();
    this.announced.push(...booking.pullEvents().map((e) => ({ type: e.type, payload: e.payload })));
    booking.pullHistory();
    this.rows.set(b.id, Booking.restore({ ...b, version: b.version + 1 }));
    return true;
  }

  async get(id: string) {
    const row = this.rows.get(id);
    return row ? Booking.restore(row.snapshot()) : null;
  }

  last: LastChange | null = null;
  async lastChange(): Promise<LastChange | null> {
    return this.last;
  }

  async hasOngoing(customerId: string) {
    return [...this.rows.values()].some((r) => r.snapshot().customerId === customerId && ONGOING.has(r.snapshot().status));
  }

  async serviceInUse(serviceId: string) {
    return [...this.rows.values()].some((r) => r.snapshot().listingId === serviceId && ONGOING.has(r.snapshot().status));
  }

  async awaitingAnswer(serviceId: string, limit: number) {
    return [...this.rows.values()].map((r) => r.snapshot()).filter((b) => b.listingId === serviceId && b.status === 'pending').slice(0, limit).map((b) => b.id);
  }

  async pendingPastDeadline(now: Date, limit: number) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.status === 'pending' && b.startsAt.getTime() - 3_600_000 <= now.getTime())
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .slice(0, limit)
      .map((b) => b.id);
  }

  async ongoingFor(customerId: string, orgId: string) {
    const found = [...this.rows.values()].find((r) => r.snapshot().customerId === customerId && r.snapshot().orgId === orgId && ONGOING.has(r.snapshot().status));
    return found?.snapshot().id ?? null;
  }
}

export class FakeReferenceCounter implements ReferenceCounter {
  last = 0;
  async next() {
    this.last += 1;
    return this.last;
  }
}

export const waivedFee: AdminFeePolicy = { current: () => ({ amount: 5_000, waived: true }) };

export const aService = (o: Partial<BookableService> = {}): BookableService => ({
  id: '0190a000-0000-7000-8000-0000000000d1',
  orgId: '0190a000-0000-7000-8000-0000000000aa',
  type: 'standard',
  title: 'AC cleaning',
  unitPrice: 150_000,
  durationKind: 'hours',
  durationHours: 1,
  maxQuantity: 10,
  active: true,
  ...o,
});

export class FakeBookingServices implements BookingServices {
  services = new Map<string, BookableService>();
  async forBooking(id: string) {
    return this.services.get(id) ?? null;
  }
}

export class FakeBookingProviders implements BookingProviders {
  live = true;
  serves = true;
  async forBooking() {
    return this.live ? { servesPoint: this.serves } : null;
  }
}

export class FakeBookingCustomers implements BookingCustomers {
  addresses = new Map<string, { userId: string; address: string; lat: number; lng: number }>();
  saved: { userId: string; label: string; address: string }[] = [];
  bookFull = false;
  banned = new Set<string>();
  async savedAddress(userId: string, id: string) {
    const a = this.addresses.get(id);
    return a && a.userId === userId ? { address: a.address, lat: a.lat, lng: a.lng } : null;
  }
  async saveAddress(userId: string, a: { label: string; address: string; lat: number; lng: number }) {
    if (this.bookFull) return false;
    this.saved.push({ userId, label: a.label, address: a.address });
    return true;
  }
  async isBanned(userId: string) {
    return this.banned.has(userId);
  }
}

export class FakeBookingSlots implements BookingSlots {
  verdict: 'held' | 'taken' | 'not_offered' = 'held';
  held: { bookingId: string; orgId: string; time: HoldTime }[] = [];
  released: { bookingId: string; reason: string }[] = [];
  opening: { opens: Date; closes: Date } | null = null;
  async hold(bookingId: string, orgId: string, time: HoldTime) {
    if (this.verdict === 'held') this.held.push({ bookingId, orgId, time });
    return this.verdict;
  }
  async release(bookingId: string, reason: string) {
    this.released.push({ bookingId, reason });
    return true;
  }
  async openingOn() {
    return this.opening;
  }
}

export class FakeBookingPhotos implements BookingPhotos {
  valid = new Set<string>();
  attached: { mediaId: string; by: string; bookingId: string }[] = [];
  async attach(mediaId: string, by: string, bookingId: string) {
    if (!this.valid.has(mediaId)) return false;
    this.attached.push({ mediaId, by, bookingId });
    return true;
  }
}

/** Timer jobs as added, by kind; a repeat (same booking and time) is kept once, like a BullMQ job id. */
export class FakeBookingTimerQueue implements BookingTimerQueue {
  jobs = new Map<string, { kind: BookingTimerKind; bookingId: string; at: Date }>();
  async add(kind: BookingTimerKind, bookingId: string, at: Date) {
    this.jobs.set(`${kind}_${bookingId}_${at.getTime()}`, { kind, bookingId, at });
  }
  async remove(kind: BookingTimerKind, bookingId: string) {
    for (const [key, job] of this.jobs) if (job.kind === kind && job.bookingId === bookingId) this.jobs.delete(key);
  }
  list() {
    return [...this.jobs.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  }
}
