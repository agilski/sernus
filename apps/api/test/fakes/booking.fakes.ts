import type { BookingStatus, BriefFieldDefinition } from '@sernus/contracts';
import type { BookingChangesQuery, BookingListQuery, BookingRepository, LastChange } from '../../src/modules/booking/application/ports/booking.repository.js';
import type { AdminFeePolicy, ReferenceCounter } from '../../src/modules/booking/application/ports/booking-support.port.js';
import type {
  BookingBriefFiles,
  BookableService,
  BookingCustomers,
  BookingPhotos,
  BookingProviders,
  BookingServices,
  BookingSlots,
  HoldTime,
} from '../../src/modules/booking/application/ports/booking-sources.port.js';
import type { BookingTimerKind, BookingTimerQueue } from '../../src/modules/booking/application/ports/booking-timers.port.js';
import { Booking, type RescheduleRequest, type StatusChange } from '../../src/modules/booking/domain/booking.js';
import { RuleViolationError } from '../../src/shared/domain/errors.js';

const ONGOING = new Set(['quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished']);

/** Bookings in memory, with the one-ongoing-service index the table has. */
export class InMemoryBookings implements BookingRepository {
  rows = new Map<string, Booking>();
  /** Reschedule request rows as written (latest state per id). */
  requests = new Map<string, RescheduleRequest & { bookingId: string }>();
  /** Status history as written, per booking. */
  history = new Map<string, StatusChange[]>();

  private keepHistory(id: string, rows: StatusChange[]) {
    this.history.set(id, [...(this.history.get(id) ?? []), ...rows]);
  }

  async list(q: BookingListQuery) {
    const key = (b: { startsAt: Date; id: string }) => [b.startsAt.getTime(), b.id] as const;
    const cmp = (a: { startsAt: Date; id: string }, b: { startsAt: Date; id: string }) => {
      const [x, y] = [key(a), key(b)];
      return x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
    };
    const dir = q.order === 'asc' ? 1 : -1;
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => (q.customerId === undefined || b.customerId === q.customerId) && (q.orgId === undefined || b.orgId === q.orgId) && (!q.ids || q.ids.includes(b.id)))
      .filter((b) => q.match.some((m) => m.status === b.status && (m.waiting === undefined || m.waiting === (b.reschedule !== null))))
      .filter((b) => !q.after || dir * cmp(b, q.after) > 0)
      .sort((a, b) => dir * cmp(a, b))
      .slice(0, q.limit)
      .map((b) => Booking.restore(b));
  }

  async histories(ids: readonly string[]) {
    return new Map(ids.map((id) => [id, [...(this.history.get(id) ?? [])].sort((a, b) => a.at.getTime() - b.at.getTime())] as const));
  }

  private allChanges() {
    return [...this.history].flatMap(([bookingId, rows]) => rows.map((r) => ({ ...r, bookingId })));
  }

  async changeOf(changeId: string) {
    const row = this.allChanges().find((r) => r.id === changeId);
    const b = row && this.rows.get(row.bookingId)?.snapshot();
    return row && b ? { bookingId: b.id, customerId: b.customerId, orgId: b.orgId, at: row.at } : null;
  }

  async changesAfter(q: BookingChangesQuery) {
    const after = (r: { at: Date; id: string }) => r.at > q.after.at || (r.at.getTime() === q.after.at.getTime() && r.id > q.after.id);
    return this.allChanges()
      .filter((r) => {
        const b = this.rows.get(r.bookingId)?.snapshot();
        if (!b) return false;
        return (q.customerId === undefined || b.customerId === q.customerId) && (q.orgId === undefined || b.orgId === q.orgId) && (!q.bookingIds || q.bookingIds.includes(b.id));
      })
      .filter(after)
      .sort((a, b) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, q.limit);
  }

  async latestReschedule(bookingId: string) {
    const all = [...this.requests.values()].filter((r) => r.bookingId === bookingId).sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
    const last = all.at(-1);
    if (!last) return null;
    const { bookingId: _b, ...request } = last;
    return request;
  }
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
    this.keepHistory(b.id, booking.pullHistory());
  }

  async save(booking: Booking) {
    if (this.stale) return false;
    const b = booking.snapshot();
    this.announced.push(...booking.pullEvents().map((e) => ({ type: e.type, payload: e.payload })));
    this.keepHistory(b.id, booking.pullHistory());
    for (const r of booking.pullRescheduleWrites()) this.requests.set(r.id, { ...r, bookingId: b.id });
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

  async completedCountOf(orgId: string) {
    return [...this.rows.values()].filter((r) => r.snapshot().orgId === orgId && r.snapshot().status === 'completed').length;
  }

  async statusCountsOf(customerId: string) {
    const counts = new Map<BookingStatus, number>();
    for (const r of this.rows.values()) {
      const b = r.snapshot();
      if (b.customerId === customerId) counts.set(b.status, (counts.get(b.status) ?? 0) + 1);
    }
    return counts;
  }

  async serviceInUse(serviceId: string) {
    return [...this.rows.values()].some((r) => r.snapshot().listingId === serviceId && ONGOING.has(r.snapshot().status));
  }

  async unconfirmedOfCustomer(customerId: string) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.customerId === customerId && ['pending', 'quote_requested', 'quote_sent', 'deposit_due'].includes(b.status))
      .map((b) => b.id);
  }

  async unconfirmedOf(orgId: string) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.orgId === orgId && ['pending', 'quote_requested', 'quote_sent', 'deposit_due'].includes(b.status))
      .map((b) => b.id);
  }

  async awaitingAnswer(serviceId: string, limit: number) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.listingId === serviceId && (b.status === 'pending' || (b.status === 'booked' && b.reschedule !== null)))
      .slice(0, limit)
      .map((b) => b.id);
  }

  async reschedulesPastAnswer(now: Date, limit: number) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.reschedule && b.reschedule.answerBy <= now)
      .sort((a, b) => a.reschedule!.answerBy.getTime() - b.reschedule!.answerBy.getTime())
      .slice(0, limit)
      .map((b) => ({ bookingId: b.id, requestId: b.reschedule!.id }));
  }

  async depositsPastDue(now: Date, limit: number) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.status === 'deposit_due' && b.deposit !== null && !b.deposit.proofAt && b.deposit.dueBy <= now)
      .slice(0, limit)
      .map((b) => b.id);
  }

  async quotesPastExpiry(now: Date, limit: number) {
    return [...this.rows.values()]
      .map((r) => r.snapshot())
      .filter((b) => b.status === 'quote_sent' && b.quote !== null && b.quote.expiresAt <= now)
      .slice(0, limit)
      .map((b) => b.id);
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
  minimumNoticeDays: null,
  active: true,
  ...o,
});

export class FakeBookingServices implements BookingServices {
  services = new Map<string, BookableService>();
  async forBooking(id: string) {
    return this.services.get(id) ?? null;
  }
  briefFields = new Map<string, BriefFieldDefinition[]>();
  async briefFieldsOf(categoryId: string | null) {
    return (categoryId && this.briefFields.get(categoryId)) || [];
  }
}

export class FakeBookingProviders implements BookingProviders {
  live = true;
  serves = true;
  categoryId: string | null = '0190a000-0000-7000-8000-0000000000c1';
  timeZone = 'Asia/Jakarta';
  paused = false;
  async forBooking() {
    return this.live ? { servesPoint: this.serves, categoryId: this.categoryId, timeZone: this.timeZone, acceptingBookings: !this.paused } : null;
  }
  summaries = new Map<string, { name: string | null; timeZone: string }>();
  async summariesOf(orgIds: readonly string[]) {
    return new Map([...this.summaries].filter(([id]) => orgIds.includes(id)));
  }
  suspended = new Set<string>();
  async isSuspended(orgId: string) {
    return this.suspended.has(orgId);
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

/** Brief files: the customer's own uploaded ones are listed in `ok`; attached and removed are recorded. */
export class FakeBookingBriefFiles implements BookingBriefFiles {
  ok = new Set<string>();
  attached: { mediaId: string; by: string; bookingId: string }[] = [];
  removed: string[] = [];
  async attach(mediaIds: readonly string[], by: string, bookingId: string) {
    if (mediaIds.some((id) => !this.ok.has(id))) return false;
    for (const mediaId of mediaIds) if (!this.attached.some((a) => a.mediaId === mediaId)) this.attached.push({ mediaId, by, bookingId });
    return true;
  }
  async remove(mediaIds: readonly string[]) {
    this.removed.push(...mediaIds);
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
  /** Days the test says nobody is free on; the rest are held. */
  takenDays: string[] = [];
  heldDays: { bookingId: string; orgId: string; days: { date: string; start: Date; end: Date }[] }[] = [];
  async holdDays(bookingId: string, orgId: string, days: readonly { date: string; start: Date; end: Date }[]) {
    const dates = days.map((d) => d.date).filter((d) => this.takenDays.includes(d));
    if (dates.length > 0) return { result: 'taken' as const, dates };
    this.heldDays.push({ bookingId, orgId, days: [...days] });
    return { result: 'held' as const };
  }
  async openingOn() {
    return this.opening;
  }
  checkVerdict: 'free' | 'taken' | 'not_offered' | 'no_hold' = 'free';
  moveVerdict: 'moved' | 'taken' | 'not_offered' | 'no_hold' = 'moved';
  checked: { bookingId: string; time: HoldTime }[] = [];
  moved: { bookingId: string; time: HoldTime }[] = [];
  async check(bookingId: string, time: HoldTime) {
    this.checked.push({ bookingId, time });
    return this.checkVerdict;
  }
  async move(bookingId: string, time: HoldTime) {
    if (this.moveVerdict === 'moved') this.moved.push({ bookingId, time });
    return this.moveVerdict;
  }
}

export class FakeBookingPhotos implements BookingPhotos {
  valid = new Set<string>();
  /** When each file's upload began (for `uploadedFrom`); unset is the epoch's start. */
  uploadedAt = new Map<string, Date>();
  attached: { mediaId: string; by: string; bookingId: string; uploadedFrom?: Date }[] = [];
  async attach(mediaId: string, by: string, bookingId: string, uploadedFrom?: Date) {
    if (!this.valid.has(mediaId)) return false;
    if (uploadedFrom && (this.uploadedAt.get(mediaId) ?? new Date(0)) < uploadedFrom) return false;
    this.attached.push(uploadedFrom ? { mediaId, by, bookingId, uploadedFrom } : { mediaId, by, bookingId });
    return true;
  }
}

/** Timer jobs as added, by kind; a repeat (same booking and time) is kept once, like a BullMQ job id. */
export class FakeBookingTimerQueue implements BookingTimerQueue {
  jobs = new Map<string, { kind: BookingTimerKind; bookingId: string; at: Date; ref?: string }>();
  async add(kind: BookingTimerKind, bookingId: string, at: Date, ref?: string) {
    const key = `${kind}_${bookingId}_${ref ?? ''}_${at.getTime()}`;
    if (!this.jobs.has(key)) this.jobs.set(key, ref === undefined ? { kind, bookingId, at } : { kind, bookingId, at, ref });
  }
  async remove(kind: BookingTimerKind, bookingId: string) {
    for (const [key, job] of this.jobs) if (job.kind === kind && job.bookingId === bookingId) this.jobs.delete(key);
  }
  list() {
    return [...this.jobs.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  }
}

/** The team for reads: names by member, and which member a user is. */
export class FakeBookingTeam {
  people: { orgId: string; memberId: string; userId: string; name: string | null }[] = [];
  async members(orgId: string) {
    return this.people.filter((p) => p.orgId === orgId).map(({ memberId, name }) => ({ memberId, name }));
  }
  async memberIdOf(orgId: string, userId: string) {
    return this.people.find((p) => p.orgId === orgId && p.userId === userId)?.memberId ?? null;
  }
}

/** Who does each booking's job (dispatch's side), set directly. */
export class FakeBookingOperators {
  operators = new Map<string, string>();
  jobs = new Map<string, string[]>();
  async operatorsOf(ids: readonly string[]) {
    return new Map([...this.operators].filter(([id]) => ids.includes(id)));
  }
  async jobsOf(orgId: string, memberId: string, _since: Date) {
    return this.jobs.get(`${orgId}:${memberId}`) ?? [];
  }
}
