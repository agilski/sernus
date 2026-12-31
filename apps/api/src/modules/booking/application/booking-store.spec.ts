import { describe, expect, it } from 'vitest';
import { ConflictError } from '../../../shared/domain/errors.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import type { BookingRepository, LastChange } from './ports/booking.repository.js';
import type { ReferenceCounter } from './ports/booking-support.port.js';

const now = new Date('2026-12-13T05:00:00Z'); // December on the Jakarta calendar
const start = new Date('2026-12-20T03:00:00Z');
const input = {
  id: '0190a000-0000-7000-8000-0000000000b1',
  customerId: '0190a000-0000-7000-8000-000000000c01',
  orgId: '0190a000-0000-7000-8000-0000000000aa',
  services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 75_000, hours: 1 }],
  startsAt: start,
  endsAt: new Date(start.getTime() + 3_600_000),
  allDay: false,
  address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
  now,
};

class FakeBookings implements BookingRepository {
  saved: Booking[] = [];
  stale = false;
  last: LastChange | null = null;
  async create(b: Booking) {
    this.saved.push(b);
  }
  async save() {
    return !this.stale;
  }
  async announce() {}
  async get() {
    return null;
  }
  async lastChange() {
    return this.last;
  }
  async ongoingFor() {
    return null;
  }
  async hasOngoing() {
    return false;
  }
  async statusCountsOf() {
    return new Map();
  }
  async completedCountOf() {
    return 0;
  }
  async serviceInUse() {
    return false;
  }
  async pendingPastDeadline() {
    return [];
  }
  async depositsPastDue() {
    return [];
  }

  async quotesPastExpiry() {
    return [];
  }
  async awaitingAnswer() {
    return [];
  }
  async unconfirmedOfCustomer() {
    return [];
  }

  async unconfirmedOf() {
    return [];
  }
  async reschedulesPastAnswer() {
    return [];
  }
  async list() {
    return [];
  }
  async histories() {
    return new Map();
  }
  async changeOf() {
    return null;
  }
  async changesAfter() {
    return [];
  }
  async latestReschedule() {
    return null;
  }
}

/** Per-month counters like the table's: each month counts from 1. */
class FakeCounter implements ReferenceCounter {
  months = new Map<string, number>();
  async next(month: string) {
    const n = (this.months.get(month) ?? 0) + 1;
    this.months.set(month, n);
    return n;
  }
}

const setup = (waived = true) => {
  const repo = new FakeBookings();
  const counter = new FakeCounter();
  const uow = new FakeUnitOfWork();
  const names = { namesOf: async (ids: readonly string[]) => new Map(ids.map((id) => [id, id === 'u-admin' ? 'Rina' : null])) };
  const store = new BookingStore(repo, { current: () => ({ amount: 5_000, waived }) }, counter, names, uow);
  return { repo, store, counter, uow };
};

describe('BookingStore.create', () => {
  it('snapshots the admin fee and takes the next reference of the month, from 1', async () => {
    const { repo, store } = setup(false);
    const first = await store.create(input);
    const second = await store.create({ ...input, id: '0190a000-0000-7000-8000-0000000000b2' });
    expect(first.snapshot()).toMatchObject({ referenceNo: 'SRN-2612-0001', adminFee: 5_000, adminFeeWaived: false });
    expect(second.snapshot().referenceNo).toBe('SRN-2612-0002');
    expect(repo.saved).toHaveLength(2);
  });

  it('a new month starts again at 1', async () => {
    const { store, counter } = setup();
    counter.months.set('2612', 41);
    const january = await store.create({ ...input, now: new Date('2026-12-31T17:00:00Z'), startsAt: new Date('2027-01-05T03:00:00Z'), endsAt: new Date('2027-01-05T04:00:00Z') });
    expect(january.snapshot().referenceNo).toBe('SRN-2701-0001');
  });

  it('takes the number and saves the booking in one unit of work', async () => {
    const { store, uow } = setup();
    await store.create(input);
    expect(uow.runs).toBe(1);
  });
});

describe('BookingStore.save', () => {
  const booking = () => Booking.create({ ...input, referenceNo: 'SRN-2612-0001', adminFee: { amount: 5_000, waived: true } });

  it('saves when the version still matches', async () => {
    const { store } = setup();
    await expect(store.save(booking())).resolves.toBeUndefined();
  });

  it('a lost version check is a conflict naming who changed the booking first', async () => {
    const { repo, store } = setup();
    repo.stale = true;
    repo.last = { actorKind: 'member', actorId: 'u-admin', actorRole: 'admin', at: now };
    const error = await store.save(booking()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).details).toEqual({ changedBy: { name: 'Rina' } });
  });

  it('a change by the system or a deleted account is a conflict without a name', async () => {
    const { repo, store } = setup();
    repo.stale = true;
    repo.last = { actorKind: 'system', actorId: null, actorRole: null, at: now };
    const error = await store.save(booking()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).details).toBeUndefined();
  });
});
