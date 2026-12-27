import { describe, expect, it } from 'vitest';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking, confirmByOf, type BookedLine, type BookingActor, type NewBooking, type NewQuoteRequest, type QuoteBrief, type QuoteInput } from './booking.js';
import { bookingReference, referenceMonth } from './booking-reference.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const start = new Date('2026-12-20T03:00:00Z'); // 10:00 WIB
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);
const ms = (d: Date, delta: number) => new Date(d.getTime() + delta);

const customer: BookingActor = { kind: 'customer', userId: CUSTOMER };
const otherCustomer: BookingActor = { kind: 'customer', userId: '0190a000-0000-7000-8000-000000000c02' };
const member = (role: 'owner' | 'admin' | 'operator', o: { assigned?: boolean; orgId?: string } = {}): BookingActor => ({
  kind: 'member',
  userId: `0190a000-0000-7000-8000-00000000${role === 'owner' ? '0001' : role === 'admin' ? '0002' : '0003'}`,
  orgId: o.orgId ?? ORG,
  role,
  assigned: o.assigned ?? false,
});
const owner = member('owner');
const admin = member('admin');
const operator = member('operator', { assigned: true });
const system: BookingActor = { kind: 'system' };

const line = (o: Partial<BookedLine> = {}): BookedLine => ({ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, unitPrice: 75_000, hours: 1, ...o });
const newBooking = (o: Partial<NewBooking> = {}): NewBooking => ({
  id: '0190a000-0000-7000-8000-0000000000b1',
  referenceNo: 'SRN-2612-4821',
  customerId: CUSTOMER,
  orgId: ORG,
  services: [line()],
  startsAt: start,
  endsAt: new Date(start.getTime() + 2 * 3_600_000),
  allDay: false,
  adminFee: { amount: 5_000, waived: true },
  address: { address: 'Jl. Melati 12, Bekasi', details: 'Blue gate', lat: -6.24, lng: 106.99 },
  notes: 'Two split units',
  photoMediaId: null,
  now: hoursBefore(48),
  ...o,
});

const pending = () => {
  const b = Booking.create(newBooking());
  b.pullEvents();
  b.pullHistory();
  return b;
};
const at = (status: 'booked' | 'on_the_way' | 'on_progress' | 'finished') => {
  const b = pending();
  b.confirm({ actor: owner, now: hoursBefore(24) });
  if (status !== 'booked') b.startTrip({ actor: operator, now: hoursBefore(0.5) });
  if (status === 'on_progress' || status === 'finished') b.startWork({ actor: operator, now: start });
  if (status === 'finished') b.finish({ actor: operator, now: ms(start, 3_600_000) });
  b.pullEvents();
  b.pullHistory();
  return b;
};
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : e instanceof ForbiddenError ? 'FORBIDDEN' : String(e);
  }
  return 'no error';
};

describe('create', () => {
  it('starts Pending with the price, the admin fee snapshot and a history line from the customer', () => {
    const b = Booking.create(newBooking());
    const s = b.snapshot();
    expect(s).toMatchObject({ status: 'pending', type: 'standard', total: 150_000, adminFee: 5_000, adminFeeWaived: true, version: 0, submittedAt: hoursBefore(48) });
    expect(s).toMatchObject({ address: { address: 'Jl. Melati 12, Bekasi', details: 'Blue gate', lat: -6.24, lng: 106.99 }, notes: 'Two split units', photoMediaId: null });
    const history = b.pullHistory();
    expect(history).toEqual([{ id: expect.any(String), from: null, to: 'pending', actorKind: 'customer', actorId: CUSTOMER, actorRole: null, reason: null, reasonCode: null, mediaId: null, at: hoursBefore(48) }]);
    const events = b.pullEvents();
    expect(events.map((e) => e.type)).toEqual(['BookingCreated', 'BookingStatusChanged']);
    expect(events[1]!.payload).toMatchObject({ bookingId: s.id, referenceNo: 'SRN-2612-4821', orgId: ORG, customerId: CUSTOMER, from: null, to: 'pending', actorKind: 'customer' });
    // The change's own id names it in the history and the event (the apps' updates feed).
    expect(events[1]!.payload).toMatchObject({ changeId: history[0]!.id });
  });

  it('gives every status change a new time-ordered id', () => {
    const b = pending();
    b.confirm({ actor: admin, now: hoursBefore(10) });
    const [row] = b.pullHistory();
    const [event] = b.pullEvents();
    expect(row!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect((event!.payload as { changeId: string }).changeId).toBe(row!.id);
  });

  it('holds every booked service in order; the total adds them up and the first names the booking', () => {
    const freon = line({ listingId: '0190a000-0000-7000-8000-0000000000d2', title: 'AC freon refill', quantity: 1, unitPrice: 250_000 });
    const s = Booking.create(newBooking({ services: [line(), freon], endsAt: new Date(start.getTime() + 3 * 3_600_000) })).snapshot();
    expect(s.services).toEqual([line(), freon]);
    expect(s).toMatchObject({ total: 400_000, listingId: line().listingId, serviceTitle: 'AC cleaning', quantity: 2, unitPrice: 75_000 });
  });

  it('takes 1 to 5 different services', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => line({ listingId: `0190a000-0000-7000-8000-0000000000e${i}` }));
    expect(code(() => Booking.create(newBooking({ services: many(5) })))).toBe('no error');
    expect(code(() => Booking.create(newBooking({ services: many(6) })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ services: [] })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ services: [line(), line({ quantity: 1 })] })))).toBe('INVALID_BOOKING');
  });

  it('refuses a bad quantity, price, span or a start in the past', () => {
    expect(code(() => Booking.create(newBooking({ services: [line({ quantity: 0 })] })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ services: [line({ quantity: 1.5 })] })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ services: [line({ unitPrice: -1 })] })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ services: [line(), line({ listingId: '0190a000-0000-7000-8000-0000000000d2', unitPrice: 1.5 })] })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ endsAt: start })))).toBe('INVALID_BOOKING');
    expect(code(() => Booking.create(newBooking({ now: start })))).toBe('INVALID_BOOKING');
  });

  it('keeps blank notes and details as none', () => {
    const s = Booking.create(newBooking({ notes: '   ', address: { address: 'Jl. Melati 12', details: ' ', lat: -6.24, lng: 106.99 } })).snapshot();
    expect(s.notes).toBeNull();
    expect(s.address.details).toBeNull();
  });
});

describe('confirm (Pending → Booked)', () => {
  it('the Owner or an Admin confirms until 1 hour before the start', () => {
    for (const actor of [owner, admin]) {
      const b = pending();
      b.confirm({ actor, now: ms(hoursBefore(1), -1) });
      expect(b.snapshot().status).toBe('booked');
      expect(b.pullEvents()[0]!.payload).toMatchObject({ from: 'pending', to: 'booked', actorKind: 'member', actorId: actor.kind === 'member' ? actor.userId : null, actorRole: actor.kind === 'member' ? actor.role : null });
      expect(b.pullHistory()).toHaveLength(1);
    }
  });

  it('is too late from 1 hour before the start (the auto-cancel takes it)', () => {
    expect(code(() => pending().confirm({ actor: owner, now: hoursBefore(1) }))).toBe('CONFIRM_TOO_LATE');
  });

  it('an operator, the customer, another business or the system cannot confirm', () => {
    for (const actor of [operator, customer, member('owner', { orgId: OTHER_ORG }), system]) {
      expect(code(() => pending().confirm({ actor, now: hoursBefore(24) }))).toBe('FORBIDDEN');
    }
  });

  it('only from Pending', () => {
    expect(code(() => at('booked').confirm({ actor: owner, now: hoursBefore(24) }))).toBe('INVALID_TRANSITION');
  });
});

describe('decline (Pending → Cancelled by the provider)', () => {
  it('needs a reason, which the history and the event carry', () => {
    const b = pending();
    b.decline({ actor: admin, now: hoursBefore(24), reason: '  Fully booked that day ' });
    expect(b.snapshot().status).toBe('cancelled');
    expect(b.pullHistory()[0]).toMatchObject({ to: 'cancelled', reason: 'Fully booked that day' });
    const payload = b.pullEvents()[0]!.payload;
    expect(payload).toMatchObject({ to: 'cancelled', cancellation: 'declined' });
    expect(JSON.stringify(payload)).not.toContain('Fully booked');
  });

  it('is allowed inside the 2-hour window (until the auto-cancel)', () => {
    expect(code(() => pending().decline({ actor: owner, now: ms(hoursBefore(1), -1), reason: 'No one free' }))).toBe('no error');
  });

  it('refuses a missing or blank reason', () => {
    expect(code(() => pending().decline({ actor: owner, now: hoursBefore(24), reason: '  ' }))).toBe('REASON_REQUIRED');
    expect(code(() => pending().decline({ actor: owner, now: hoursBefore(24), reason: 'x'.repeat(501) }))).toBe('REASON_REQUIRED');
  });

  it('operators and customers cannot decline; only from Pending', () => {
    expect(code(() => pending().decline({ actor: operator, now: hoursBefore(24), reason: 'busy' }))).toBe('FORBIDDEN');
    expect(code(() => pending().decline({ actor: customer, now: hoursBefore(24), reason: 'busy' }))).toBe('FORBIDDEN');
    expect(code(() => at('booked').decline({ actor: owner, now: hoursBefore(24), reason: 'busy' }))).toBe('INVALID_TRANSITION');
  });
});

describe('cancel', () => {
  it('the customer cancels Pending or Booked with a reason until 2 hours before the start', () => {
    for (const b of [pending(), at('booked')]) {
      b.cancel({ actor: customer, now: ms(hoursBefore(2), -1), reason: { code: 'changed_plans' } });
      expect(b.snapshot().status).toBe('cancelled');
      expect(b.pullEvents()[0]!.payload).toMatchObject({ cancellation: 'by_customer' });
    }
  });

  it('the Owner or an Admin cancels a Booked booking until 2 hours before the start', () => {
    const b = at('booked');
    b.cancel({ actor: admin, now: hoursBefore(3), reason: { text: 'Operator sick' } });
    expect(b.pullEvents()[0]!.payload).toMatchObject({ cancellation: 'by_provider' });
  });

  it('is locked from 2 hours before the start, for both sides', () => {
    expect(code(() => pending().cancel({ actor: customer, now: hoursBefore(2), reason: { code: 'changed_plans' } }))).toBe('BOOKING_LOCKED');
    expect(code(() => at('booked').cancel({ actor: customer, now: hoursBefore(1), reason: { code: 'changed_plans' } }))).toBe('BOOKING_LOCKED');
    expect(code(() => at('booked').cancel({ actor: owner, now: hoursBefore(2), reason: { text: 'Operator sick' } }))).toBe('BOOKING_LOCKED');
    expect(code(() => at('booked').cancel({ actor: owner, now: ms(start, 1), reason: { text: 'Operator sick' } }))).toBe('BOOKING_LOCKED');
  });

  it('the history keeps who and why: the customer’s picked reason with an optional note, the provider’s own words', () => {
    const b = at('booked');
    b.pullHistory();
    b.cancel({ actor: customer, now: hoursBefore(24), reason: { code: 'other', note: '  Moving house ' } });
    expect(b.pullHistory()).toEqual([expect.objectContaining({ to: 'cancelled', actorKind: 'customer', reasonCode: 'other', reason: 'Moving house' })]);
    const c = at('booked');
    c.pullHistory();
    c.cancel({ actor: admin, now: hoursBefore(24), reason: { text: 'Operator sick' } });
    expect(c.pullHistory()).toEqual([expect.objectContaining({ actorRole: 'admin', reasonCode: null, reason: 'Operator sick' })]);
    const d = at('booked');
    d.pullHistory();
    d.cancel({ actor: customer, now: hoursBefore(24), reason: { code: 'changed_plans' } });
    expect(d.pullHistory()[0]).toMatchObject({ reasonCode: 'changed_plans', reason: null });
  });

  it('a customer picks a reason; the provider writes one (the wrong kind is REASON_REQUIRED)', () => {
    expect(code(() => at('booked').cancel({ actor: customer, now: hoursBefore(24), reason: { text: 'Plans changed' } }))).toBe('REASON_REQUIRED');
    expect(code(() => at('booked').cancel({ actor: owner, now: hoursBefore(24), reason: { code: 'changed_plans' } }))).toBe('REASON_REQUIRED');
  });

  it('the provider declines a Pending booking instead of cancelling it', () => {
    expect(code(() => pending().cancel({ actor: owner, now: hoursBefore(24), reason: { text: 'busy' } }))).toBe('USE_DECLINE');
  });

  it('another customer, an operator or another business cannot cancel', () => {
    for (const actor of [otherCustomer, operator, member('admin', { orgId: OTHER_ORG })]) {
      expect(code(() => at('booked').cancel({ actor, now: hoursBefore(24), reason: { code: 'changed_plans' } }))).toBe('FORBIDDEN');
    }
  });

  it('needs a reason; not from On the way onward', () => {
    expect(code(() => at('booked').cancel({ actor: owner, now: hoursBefore(24), reason: { text: '  ' } }))).toBe('REASON_REQUIRED');
    for (const s of ['on_the_way', 'on_progress', 'finished'] as const) {
      expect(code(() => at(s).cancel({ actor: customer, now: hoursBefore(24), reason: { code: 'changed_plans' } }))).toBe('INVALID_TRANSITION');
    }
  });
});

describe('autoCancel (system)', () => {
  it('cancels a Pending booking from 1 hour before the start', () => {
    const b = pending();
    expect(b.autoCancel({ now: hoursBefore(1) })).toBe(true);
    expect(b.snapshot().status).toBe('cancelled');
    expect(b.pullHistory()[0]).toMatchObject({ actorKind: 'system', actorId: null, reason: null });
    expect(b.pullEvents()[0]!.payload).toMatchObject({ cancellation: 'auto_cancelled', actorKind: 'system' });
  });

  it('does nothing before the deadline or once the booking has left Pending', () => {
    const early = pending();
    expect(early.autoCancel({ now: ms(hoursBefore(1), -1) })).toBe(false);
    expect(early.snapshot().status).toBe('pending');
    const booked = at('booked');
    expect(booked.autoCancel({ now: start })).toBe(false);
    expect(booked.pullEvents()).toEqual([]);
  });
});

describe('cancelForSuspension (system, 13.3)', () => {
  const as = (status: 'quote_requested' | 'quote_sent' | 'deposit_due', proofAt: Date | null = null) =>
    Booking.restore({
      ...pending().snapshot(),
      type: 'quote',
      status,
      deposit: status === 'deposit_due' ? { amount: 300_000, dueBy: start, latest: start, proofAt, paidAt: null } : null,
    });

  it('cancels Pending bookings, quote requests, sent quotes and unpaid deposits, any time before the start', () => {
    for (const b of [pending(), as('quote_requested'), as('quote_sent'), as('deposit_due')]) {
      expect(b.cancelForSuspension({ now: hoursBefore(0.5) })).toBe(true);
      expect(b.snapshot().status).toBe('cancelled');
      expect(b.pullHistory().at(-1)).toMatchObject({ actorKind: 'system', actorId: null, reason: null, reasonCode: 'provider_suspended' });
      expect(b.pullEvents().at(-1)!.payload).toMatchObject({ to: 'cancelled', cancellation: 'provider_suspended', actorKind: 'system' });
    }
  });

  it('leaves confirmed work alone, and a deposit whose proof waits for the business (money may have moved)', () => {
    for (const b of [at('booked'), at('on_the_way'), at('on_progress'), at('finished'), as('deposit_due', hoursBefore(5))]) {
      const before = b.snapshot().status;
      expect(b.cancelForSuspension({ now: hoursBefore(0.5) })).toBe(false);
      expect(b.snapshot().status).toBe(before);
      expect(b.pullEvents()).toEqual([]);
    }
  });

  it('a proof rejected while the business is suspended cancels the booking instead of asking to pay again', () => {
    const b = as('deposit_due', hoursBefore(5));
    expect(b.depositRejected({ now: hoursBefore(4), suspended: true })).toBe('cancelled');
    expect(b.snapshot().status).toBe('cancelled');
    expect(b.snapshot().deposit).toMatchObject({ proofAt: null, paidAt: null });
    expect(b.pullHistory().at(-1)).toMatchObject({ actorKind: 'system', reasonCode: 'provider_suspended' });
    const events = b.pullEvents();
    expect(events.map((e) => e.type)).not.toContain('DepositDue');
    expect(events.at(-1)!.payload).toMatchObject({ to: 'cancelled', cancellation: 'provider_suspended' });
  });
});

describe('cancelForBan (system, 13.3)', () => {
  const as = (status: 'quote_requested' | 'quote_sent' | 'deposit_due', proofAt: Date | null = null) =>
    Booking.restore({
      ...pending().snapshot(),
      type: 'quote',
      status,
      deposit: status === 'deposit_due' ? { amount: 300_000, dueBy: start, latest: start, proofAt, paidAt: null } : null,
    });

  it('cancels the banned customer’s unconfirmed work as its own kind', () => {
    for (const b of [pending(), as('quote_requested'), as('quote_sent'), as('deposit_due')]) {
      expect(b.cancelForBan({ now: hoursBefore(0.5) })).toBe(true);
      expect(b.snapshot().status).toBe('cancelled');
      expect(b.pullHistory().at(-1)).toMatchObject({ actorKind: 'system', actorId: null, reason: null, reasonCode: 'customer_banned' });
      expect(b.pullEvents().at(-1)!.payload).toMatchObject({ to: 'cancelled', cancellation: 'customer_banned', actorKind: 'system' });
    }
  });

  it('booked work goes ahead, and so does a deposit whose proof waits', () => {
    for (const b of [at('booked'), at('on_the_way'), at('finished'), as('deposit_due', hoursBefore(5))]) {
      const before = b.snapshot().status;
      expect(b.cancelForBan({ now: hoursBefore(0.5) })).toBe(false);
      expect(b.snapshot().status).toBe(before);
      expect(b.pullEvents()).toEqual([]);
    }
  });
});

describe('remindPending (system)', () => {
  it('raises a reminder for the provider while Pending and before the auto-cancel time', () => {
    const b = pending();
    expect(b.remindPending({ now: hoursBefore(2) })).toBe(true);
    expect(b.snapshot().status).toBe('pending');
    expect(b.pullHistory()).toEqual([]);
    expect(b.pullEvents()).toEqual([
      { type: 'BookingPendingReminder', occurredAt: hoursBefore(2), payload: { bookingId: b.snapshot().id, orgId: ORG, type: 'standard', startsAt: start.toISOString(), confirmBy: hoursBefore(1).toISOString() } },
    ]);
  });

  it('stays quiet once the booking left Pending or the auto-cancel time came', () => {
    const late = pending();
    expect(late.remindPending({ now: hoursBefore(1) })).toBe(false);
    expect(late.pullEvents()).toEqual([]);
    const booked = at('booked');
    expect(booked.remindPending({ now: hoursBefore(4) })).toBe(false);
    expect(booked.pullEvents()).toEqual([]);
  });
});

describe('remindAppointment (system, 10.2)', () => {
  it('raises the appointment reminder while Booked and before the start', () => {
    const b = at('booked');
    b.pullEvents();
    expect(b.remindAppointment({ now: hoursBefore(2) })).toBe(true);
    expect(b.pullHistory()).toEqual([]);
    expect(b.pullEvents()).toEqual([
      { type: 'AppointmentReminderDue', occurredAt: hoursBefore(2), payload: { bookingId: b.snapshot().id, orgId: ORG, customerId: CUSTOMER, startsAt: start.toISOString() } },
    ]);
  });

  it('stays quiet when not Booked (still Pending, on the way, cancelled) or once the start came', () => {
    const p = pending();
    p.pullEvents();
    expect(p.remindAppointment({ now: hoursBefore(2) })).toBe(false);
    const onTheWay = at('on_the_way');
    onTheWay.pullEvents();
    expect(onTheWay.remindAppointment({ now: hoursBefore(1) })).toBe(false);
    const booked = at('booked');
    booked.pullEvents();
    expect(booked.remindAppointment({ now: start })).toBe(false);
    expect([...p.pullEvents(), ...onTheWay.pullEvents(), ...booked.pullEvents()]).toEqual([]);
  });
});

describe('the job (Booked → On the way → On progress → Finished)', () => {
  it('the assigned operator starts the trip and the work, and finishes', () => {
    const b = at('booked');
    b.startTrip({ actor: operator, now: hoursBefore(0.5) });
    b.startWork({ actor: operator, now: start });
    b.finish({ actor: operator, now: ms(start, 3_600_000) });
    expect(b.snapshot().status).toBe('finished');
    expect(b.pullEvents().map((e) => (e.payload as { to: string }).to)).toEqual(['on_the_way', 'on_progress', 'finished']);
  });

  it('the Owner who assigned themselves counts as the assigned member', () => {
    const b = at('booked');
    b.startTrip({ actor: member('owner', { assigned: true }), now: hoursBefore(0.5) });
    expect(b.snapshot().status).toBe('on_the_way');
  });

  it('an operator who is not assigned, an unassigned Owner or the customer cannot start the trip', () => {
    for (const actor of [member('operator'), owner, customer]) {
      expect(code(() => at('booked').startTrip({ actor, now: hoursBefore(0.5) }))).toBe('FORBIDDEN');
    }
  });

  it('the trip opens exactly 2 hours before the start, and stays open after the start time (late)', () => {
    const early = (() => {
      try {
        at('booked').startTrip({ actor: operator, now: ms(hoursBefore(2), -1) });
      } catch (e) {
        return e as RuleViolationError;
      }
    })();
    expect(early?.code).toBe('TRIP_TOO_EARLY');
    expect(early?.details).toEqual({ opensAt: hoursBefore(2).toISOString() });
    for (const now of [hoursBefore(2), ms(start, 3_600_000)]) {
      const b = at('booked');
      b.startTrip({ actor: operator, now });
      expect(b.snapshot().status).toBe('on_the_way');
    }
  });

  it('only the assigned member starts the work', () => {
    expect(code(() => at('on_the_way').startWork({ actor: admin, now: start }))).toBe('FORBIDDEN');
  });

  it('the Owner or an Admin may also mark it Finished', () => {
    const b = at('on_progress');
    b.finish({ actor: admin, now: ms(start, 3_600_000) });
    expect(b.snapshot().status).toBe('finished');
    expect(code(() => at('on_progress').finish({ actor: customer, now: start }))).toBe('FORBIDDEN');
  });

  it('steps cannot be skipped', () => {
    expect(code(() => at('booked').startWork({ actor: operator, now: start }))).toBe('INVALID_TRANSITION');
    expect(code(() => pending().startTrip({ actor: operator, now: start }))).toBe('INVALID_TRANSITION');
    expect(code(() => at('on_the_way').finish({ actor: operator, now: start }))).toBe('INVALID_TRANSITION');
  });
});

describe('complete (Finished → Completed)', () => {
  it('Sernus completes it on a payment case (13.1): a system move, only from Finished', () => {
    const b = at('finished');
    b.completeBySernus({ now: ms(start, 7_200_000) });
    expect(b.snapshot().status).toBe('completed');
    expect(b.pullHistory()).toMatchObject([{ from: 'finished', to: 'completed', actorKind: 'system' }]);
    expect(code(() => at('on_progress').completeBySernus({ now: start }))).toBe('INVALID_TRANSITION');
  });

  it('the Owner or an Admin completes on a transfer or QRIS proof', () => {
    for (const actor of [owner, admin]) {
      const b = at('finished');
      b.complete({ actor, now: ms(start, 7_200_000), via: 'proof' });
      expect(b.snapshot().status).toBe('completed');
    }
  });

  it('cash is completed only by the operator who did the job', () => {
    const b = at('finished');
    b.complete({ actor: operator, now: ms(start, 7_200_000), via: 'cash' });
    expect(b.snapshot().status).toBe('completed');
    expect(code(() => at('finished').complete({ actor: owner, now: start, via: 'cash' }))).toBe('FORBIDDEN');
    expect(code(() => at('finished').complete({ actor: operator, now: start, via: 'proof' }))).toBe('FORBIDDEN');
  });

  it('only from Finished; nothing leaves Completed or Cancelled', () => {
    expect(code(() => at('on_progress').complete({ actor: owner, now: start, via: 'proof' }))).toBe('INVALID_TRANSITION');
    const done = at('finished');
    done.complete({ actor: owner, now: start, via: 'proof' });
    expect(code(() => done.complete({ actor: owner, now: start, via: 'proof' }))).toBe('INVALID_TRANSITION');
    const cancelled = pending();
    cancelled.cancel({ actor: customer, now: hoursBefore(24), reason: { code: 'changed_plans' } });
    expect(code(() => cancelled.confirm({ actor: owner, now: hoursBefore(24) }))).toBe('INVALID_TRANSITION');
  });
});

describe('reschedule (roadmap 6.6)', () => {
  const REQ = '0190a000-0000-7000-8000-0000000000e1';
  const later = (h: number, hours = 2) => ({ startsAt: new Date(start.getTime() + h * 3_600_000), endsAt: new Date(start.getTime() + (h + hours) * 3_600_000), allDay: false });
  const requested = () => {
    const b = at('booked');
    b.requestReschedule({ actor: customer, now: hoursBefore(24), id: REQ, time: later(4) });
    b.pullEvents();
    b.pullRescheduleWrites();
    return b;
  };

  describe('Pending: the time simply changes', () => {
    it('by the customer until 2 hours before the current start', () => {
      const b = pending();
      b.changeTime({ actor: customer, now: ms(hoursBefore(2), -1), time: later(4) });
      expect(b.snapshot()).toMatchObject({ status: 'pending', ...later(4) });
      expect(b.reschedule()).toBeNull();
      const [event] = b.pullEvents();
      expect(event).toMatchObject({ type: 'BookingRescheduled', payload: { bookingId: b.snapshot().id, status: 'pending', from: { startsAt: start.toISOString() }, to: { startsAt: later(4).startsAt.toISOString() }, requestId: null, actorKind: 'customer' } });
      expect(b.pullHistory()).toEqual([]);
    });

    it('is locked from 2 hours before, the same time is refused, and only the customer may', () => {
      expect(code(() => pending().changeTime({ actor: customer, now: hoursBefore(2), time: later(4) }))).toBe('BOOKING_LOCKED');
      expect(code(() => pending().changeTime({ actor: customer, now: hoursBefore(24), time: later(0) }))).toBe('SAME_TIME');
      expect(code(() => pending().changeTime({ actor: otherCustomer, now: hoursBefore(24), time: later(4) }))).toBe('FORBIDDEN');
      expect(code(() => pending().changeTime({ actor: owner, now: hoursBefore(24), time: later(4) }))).toBe('FORBIDDEN');
      expect(code(() => at('booked').changeTime({ actor: customer, now: hoursBefore(24), time: later(4) }))).toBe('INVALID_TRANSITION');
    });
  });

  describe('Booked: a request the provider answers', () => {
    it('the customer asks until 2 hours before; the booking keeps its time', () => {
      const b = at('booked');
      b.requestReschedule({ actor: customer, now: ms(hoursBefore(2), -1), id: REQ, time: later(4) });
      expect(b.snapshot()).toMatchObject({ status: 'booked', startsAt: start });
      expect(b.reschedule()).toMatchObject({ id: REQ, status: 'pending', ...later(4), requestedBy: CUSTOMER, answerBy: hoursBefore(1), decidedAt: null, reason: null });
      expect(b.pullEvents()).toMatchObject([{ type: 'RescheduleRequested', payload: { requestId: REQ, bookingId: b.snapshot().id, startsAt: later(4).startsAt.toISOString(), answerBy: hoursBefore(1).toISOString() } }]);
      expect(b.pullRescheduleWrites()).toMatchObject([{ id: REQ, status: 'pending' }]);
    });

    it('refuses from 2 hours before, a second waiting request, the same time, anyone else, and other statuses', () => {
      expect(code(() => at('booked').requestReschedule({ actor: customer, now: hoursBefore(2), id: REQ, time: later(4) }))).toBe('BOOKING_LOCKED');
      expect(code(() => requested().requestReschedule({ actor: customer, now: hoursBefore(20), id: 'x', time: later(6) }))).toBe('RESCHEDULE_PENDING');
      expect(code(() => at('booked').requestReschedule({ actor: customer, now: hoursBefore(24), id: REQ, time: later(0) }))).toBe('SAME_TIME');
      expect(code(() => at('booked').requestReschedule({ actor: otherCustomer, now: hoursBefore(24), id: REQ, time: later(4) }))).toBe('FORBIDDEN');
      expect(code(() => at('booked').requestReschedule({ actor: admin, now: hoursBefore(24), id: REQ, time: later(4) }))).toBe('FORBIDDEN');
      expect(code(() => pending().requestReschedule({ actor: customer, now: hoursBefore(24), id: REQ, time: later(4) }))).toBe('INVALID_TRANSITION');
      expect(code(() => at('on_the_way').requestReschedule({ actor: customer, now: hoursBefore(3), id: REQ, time: later(4) }))).toBe('INVALID_TRANSITION');
    });

    it('the customer withdraws it, then may ask again', () => {
      const b = requested();
      expect(b.withdrawReschedule({ actor: customer, now: hoursBefore(20) })).toMatchObject({ id: REQ, status: 'withdrawn', decidedBy: CUSTOMER, decidedAt: hoursBefore(20) });
      expect(b.reschedule()).toBeNull();
      expect(b.pullEvents()).toMatchObject([{ type: 'RescheduleRequestClosed', payload: { requestId: REQ, outcome: 'withdrawn', actorKind: 'customer' } }]);
      expect(b.pullRescheduleWrites()).toMatchObject([{ id: REQ, status: 'withdrawn' }]);
      b.requestReschedule({ actor: customer, now: hoursBefore(19), id: 'r2', time: later(6) });
      expect(b.reschedule()).toMatchObject({ id: 'r2', status: 'pending' });
      expect(code(() => at('booked').withdrawReschedule({ actor: customer, now: hoursBefore(20) }))).toBe('NO_RESCHEDULE_REQUEST');
      expect(code(() => requested().withdrawReschedule({ actor: admin, now: hoursBefore(20) }))).toBe('FORBIDDEN');
    });

    it('the Owner or an Admin declines with a reason the customer sees; the time stays', () => {
      const b = requested();
      expect(b.declineReschedule({ actor: admin, now: hoursBefore(10), reason: ' Fully booked ' })).toMatchObject({ status: 'declined', reason: 'Fully booked', decidedBy: admin.kind === 'member' ? admin.userId : '' });
      expect(b.snapshot().startsAt).toEqual(start);
      expect(b.pullEvents()).toMatchObject([{ type: 'RescheduleRequestClosed', payload: { outcome: 'declined', actorKind: 'member', actorRole: 'admin' } }]);
      expect(code(() => requested().declineReschedule({ actor: owner, now: hoursBefore(10), reason: ' ' }))).toBe('REASON_REQUIRED');
      expect(code(() => requested().declineReschedule({ actor: operator, now: hoursBefore(10), reason: 'No' }))).toBe('FORBIDDEN');
      expect(code(() => requested().declineReschedule({ actor: member('owner', { orgId: OTHER_ORG }), now: hoursBefore(10), reason: 'No' }))).toBe('FORBIDDEN');
      expect(code(() => requested().declineReschedule({ actor: owner, now: hoursBefore(1), reason: 'No' }))).toBe('RESCHEDULE_EXPIRED');
      expect(code(() => at('booked').declineReschedule({ actor: owner, now: hoursBefore(10), reason: 'No' }))).toBe('NO_RESCHEDULE_REQUEST');
    });

    it('accepting until 1 hour before the current start moves the booking', () => {
      const b = requested();
      expect(b.acceptReschedule({ actor: owner, now: ms(hoursBefore(1), -1) })).toMatchObject({ id: REQ, status: 'accepted', decidedAt: ms(hoursBefore(1), -1) });
      expect(b.snapshot()).toMatchObject({ status: 'booked', ...later(4) });
      expect(b.reschedule()).toBeNull();
      expect(b.pullEvents()).toMatchObject([
        { type: 'BookingRescheduled', payload: { status: 'booked', from: { startsAt: start.toISOString() }, to: { startsAt: later(4).startsAt.toISOString() }, requestId: REQ, actorKind: 'member' } },
        { type: 'RescheduleRequestClosed', payload: { requestId: REQ, outcome: 'accepted' } },
      ]);
      expect(code(() => requested().acceptReschedule({ actor: owner, now: hoursBefore(1) }))).toBe('RESCHEDULE_EXPIRED');
      expect(code(() => requested().acceptReschedule({ actor: operator, now: hoursBefore(10) }))).toBe('FORBIDDEN');
      expect(code(() => at('booked').acceptReschedule({ actor: owner, now: hoursBefore(10) }))).toBe('NO_RESCHEDULE_REQUEST');
    });

    it('expires unanswered at 1 hour before the current start (the system); the time stays', () => {
      const b = requested();
      expect(b.expireReschedule({ now: ms(hoursBefore(1), -1), requestId: REQ })).toBe(false);
      expect(b.expireReschedule({ now: hoursBefore(1), requestId: 'other' })).toBe(false);
      expect(b.expireReschedule({ now: hoursBefore(1), requestId: REQ })).toBe(true);
      expect(b.snapshot().startsAt).toEqual(start);
      expect(b.pullEvents()).toMatchObject([{ type: 'RescheduleRequestClosed', payload: { outcome: 'expired', actorKind: 'system', actorId: null } }]);
      expect(b.pullRescheduleWrites()).toMatchObject([{ id: REQ, status: 'expired', decidedBy: null }]);
      expect(b.expireReschedule({ now: hoursBefore(1), requestId: REQ })).toBe(false);
    });

    it('a cancel closes a waiting request; so does the job starting', () => {
      const c = requested();
      c.cancel({ actor: customer, now: hoursBefore(10), reason: { code: 'changed_plans' } });
      expect(c.pullRescheduleWrites()).toMatchObject([{ id: REQ, status: 'cancelled' }]);
      expect(c.pullEvents().map((e) => e.type)).toEqual(['RescheduleRequestClosed', 'BookingStatusChanged']);
      const t = requested();
      t.startTrip({ actor: operator, now: hoursBefore(0.5) });
      expect(t.pullRescheduleWrites()).toMatchObject([{ id: REQ, status: 'expired' }]);
      expect(t.reschedule()).toBeNull();
    });

    it('restores with its waiting request', () => {
      const b = requested();
      const again = Booking.restore(b.snapshot());
      expect(again.reschedule()).toMatchObject({ id: REQ, status: 'pending' });
      expect(again.acceptReschedule({ actor: admin, now: hoursBefore(10) }).status).toBe('accepted');
    });
  });
});

describe('restore', () => {
  it('rebuilds a saved booking without events or history', () => {
    const s = at('booked').snapshot();
    const b = Booking.restore({ ...s, version: 3 });
    expect(b.snapshot()).toEqual({ ...s, version: 3 });
    expect(b.pullEvents()).toEqual([]);
    expect(b.pullHistory()).toEqual([]);
  });
});

describe('bookingReference', () => {
  it('is SRN-YYMM-NNNN with the month on the Jakarta calendar', () => {
    expect(referenceMonth(new Date('2026-11-30T16:59:59Z'))).toBe('2611');
    expect(referenceMonth(new Date('2026-11-30T17:00:00Z'))).toBe('2612');
    expect(bookingReference('2611', 4821)).toBe('SRN-2611-4821');
    expect(bookingReference('2612', 1)).toBe('SRN-2612-0001');
  });

  it('grows to 5 digits past 9999 in a month', () => {
    expect(bookingReference('2612', 10_000)).toBe('SRN-2612-10000');
    expect(bookingReference('2612', 99_999)).toBe('SRN-2612-99999');
  });

  it('counts from 1 and refuses a bad month or number', () => {
    expect(() => bookingReference('2612', 0)).toThrow();
    expect(() => bookingReference('2612', 100_000)).toThrow();
    expect(() => bookingReference('2612', 1.5)).toThrow();
    expect(() => bookingReference('26-12', 1)).toThrow();
  });
});

describe('no-shows (8.3)', () => {
  const PHOTO = '0190a000-0000-7000-8000-000000000a01';
  const arrived = ms(start, -10 * 60_000); // 09:50, before the start
  const failWith = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e as RuleViolationError;
    }
  };

  it('Customer not there: the member on the job cancels from On the way 30 minutes after the later of arriving and the start', () => {
    const b = at('on_the_way');
    const opensAt = ms(start, 30 * 60_000);
    const early = failWith(() => b.customerNotThere({ actor: operator, now: ms(opensAt, -1), arrivedAt: arrived, photoMediaId: PHOTO }));
    expect(early?.code).toBe('NO_SHOW_TOO_EARLY');
    expect(early?.details).toEqual({ opensAt: opensAt.toISOString() });
    b.customerNotThere({ actor: operator, now: opensAt, arrivedAt: arrived, photoMediaId: PHOTO });
    expect(b.snapshot().status).toBe('cancelled');
    const [event] = b.pullEvents();
    expect(event!.payload).toMatchObject({ from: 'on_the_way', to: 'cancelled', actorKind: 'member', cancellation: 'customer_not_there' });
    expect(b.pullHistory()).toEqual([expect.objectContaining({ from: 'on_the_way', to: 'cancelled', reasonCode: 'customer_not_there', reason: null, mediaId: PHOTO })]);
  });

  it('Customer not there: arriving after the start counts from the arrival', () => {
    const late = ms(start, 20 * 60_000);
    expect(code(() => at('on_the_way').customerNotThere({ actor: operator, now: ms(late, 30 * 60_000 - 1), arrivedAt: late, photoMediaId: PHOTO }))).toBe('NO_SHOW_TOO_EARLY');
    expect(code(() => at('on_the_way').customerNotThere({ actor: operator, now: ms(late, 30 * 60_000), arrivedAt: late, photoMediaId: PHOTO }))).toBe('no error');
  });

  it('Customer not there: not before arriving, only by the member on the job, only from On the way', () => {
    const now = ms(start, 3_600_000);
    expect(code(() => at('on_the_way').customerNotThere({ actor: operator, now, arrivedAt: null, photoMediaId: PHOTO }))).toBe('NOT_ARRIVED');
    for (const actor of [member('operator'), owner, admin, customer]) {
      expect(code(() => at('on_the_way').customerNotThere({ actor, now, arrivedAt: arrived, photoMediaId: PHOTO }))).toBe('FORBIDDEN');
    }
    for (const status of ['booked', 'on_progress'] as const) {
      expect(code(() => at(status).customerNotThere({ actor: operator, now, arrivedAt: arrived, photoMediaId: PHOTO }))).toBe('INVALID_TRANSITION');
    }
  });

  it("Technician didn't come: the customer cancels a Booked booking from 1 hour after the start", () => {
    const opensAt = ms(start, 3_600_000);
    const early = failWith(() => at('booked').technicianDidntCome({ actor: customer, now: ms(opensAt, -1) }));
    expect(early?.code).toBe('NO_SHOW_TOO_EARLY');
    expect(early?.details).toEqual({ opensAt: opensAt.toISOString() });
    const b = at('booked');
    b.technicianDidntCome({ actor: customer, now: opensAt });
    expect(b.snapshot().status).toBe('cancelled');
    expect(b.pullEvents().at(-1)!.payload).toMatchObject({ from: 'booked', to: 'cancelled', actorKind: 'customer', cancellation: 'technician_didnt_come' });
    expect(b.pullHistory()).toEqual([expect.objectContaining({ to: 'cancelled', reasonCode: 'technician_didnt_come' })]);
  });

  it("Technician didn't come: only the booking's customer, only while Booked, only for a standard booking", () => {
    const now = ms(start, 2 * 3_600_000);
    for (const actor of [otherCustomer, owner, operator]) expect(code(() => at('booked').technicianDidntCome({ actor, now }))).toBe('FORBIDDEN');
    for (const status of ['on_the_way', 'on_progress'] as const) expect(code(() => at(status).technicianDidntCome({ actor: customer, now }))).toBe('INVALID_TRANSITION');
    const quote = Booking.restore({ ...at('booked').snapshot(), type: 'quote' });
    expect(code(() => quote.technicianDidntCome({ actor: customer, now }))).toBe('INVALID_TRANSITION');
  });
});

describe('quote requests (12.1)', () => {
  it('confirmByOf: the answer deadline while waiting for the first answer, else null', () => {
    const startsAt = new Date('2027-01-10T17:00:00Z');
    expect(confirmByOf({ type: 'standard', status: 'pending', startsAt })).toEqual(new Date('2027-01-10T16:00:00Z'));
    expect(confirmByOf({ type: 'quote', status: 'quote_requested', startsAt })).toEqual(new Date('2027-01-10T11:00:00Z'));
    expect(confirmByOf({ type: 'quote', status: 'quote_sent', startsAt })).toBeNull();
    expect(confirmByOf({ type: 'standard', status: 'booked', startsAt })).toBeNull();
  });

  // The first date, 9 Jan 2027, starts at 00:00 WIB = 8 Jan 17:00 UTC; three days run to 12 Jan 00:00 WIB.
  const firstDay = new Date('2027-01-08T17:00:00Z');
  const lastEnd = new Date('2027-01-11T17:00:00Z');
  const beforeFirst = (h: number) => new Date(firstDay.getTime() - h * 3_600_000);
  const brief = (o: Partial<QuoteBrief> = {}): QuoteBrief => ({
    custom: false,
    projectName: null,
    startDate: '2027-01-09',
    days: 3,
    budget: { min: null, max: 10_000_000 },
    questions: [{ key: 'units', type: 'number', label: { en: 'Number of units' } }],
    answers: { units: 12 },
    fileIds: [],
    ...o,
  });
  const request = (o: Partial<NewQuoteRequest> = {}): NewQuoteRequest => ({
    id: '0190a000-0000-7000-8000-0000000000b9',
    referenceNo: 'SRN-2612-4822',
    customerId: CUSTOMER,
    orgId: ORG,
    listingId: '0190a000-0000-7000-8000-0000000000d9',
    title: 'New building AC setup',
    startsAt: firstDay,
    endsAt: lastEnd,
    address: { address: 'Jl. Melati 12, Bekasi', details: null, lat: -6.24, lng: 106.99 },
    notes: 'Twelve units on three floors',
    brief: brief(),
    adminFee: { amount: 5_000, waived: true },
    now: beforeFirst(48),
    ...o,
  });
  const requested = (o: Partial<NewQuoteRequest> = {}) => {
    const b = Booking.requestQuote(request(o));
    b.pullEvents();
    b.pullHistory();
    return b;
  };

  it('a request is Quote requested, whole days, no price yet; BookingCreated and the first history row', () => {
    const b = Booking.requestQuote(request());
    expect(b.snapshot()).toMatchObject({
      type: 'quote',
      status: 'quote_requested',
      serviceTitle: 'New building AC setup',
      quantity: 1,
      unitPrice: 0,
      total: 0,
      services: [],
      startsAt: firstDay,
      endsAt: lastEnd,
      allDay: true,
      notes: 'Twelve units on three floors',
      photoMediaId: null,
      brief: brief(),
      version: 0,
    });
    expect(b.pullEvents()[0]).toMatchObject({ type: 'BookingCreated', payload: { type: 'quote', listingId: '0190a000-0000-7000-8000-0000000000d9', startsAt: firstDay.toISOString() } });
    expect(b.pullHistory()).toMatchObject([{ from: null, to: 'quote_requested', actorKind: 'customer', actorId: CUSTOMER }]);
  });

  it('a custom request has no service and goes by its project name', () => {
    const b = Booking.requestQuote(request({ listingId: null, title: 'Office AC overhaul', brief: brief({ custom: true, projectName: 'Office AC overhaul' }) }));
    expect(b.snapshot()).toMatchObject({ listingId: null, serviceTitle: 'Office AC overhaul' });
    expect(() => Booking.requestQuote(request({ listingId: null }))).toThrow(expect.objectContaining({ code: 'INVALID_BOOKING' }));
  });

  it('must come in more than 6 hours before the first date starts', () => {
    expect(() => Booking.requestQuote(request({ now: beforeFirst(6) }))).toThrow(expect.objectContaining({ code: 'QUOTE_DATE_NOT_OFFERED' }));
    expect(Booking.requestQuote(request({ now: ms(beforeFirst(6), -1) })).snapshot().status).toBe('quote_requested');
  });

  it('the provider declines it with a reason; the customer withdraws it with one of theirs', () => {
    const declined = requested();
    declined.decline({ actor: admin, now: beforeFirst(24), reason: 'Fully booked that week' });
    expect(declined.pullHistory()).toMatchObject([{ from: 'quote_requested', to: 'cancelled', reason: 'Fully booked that week' }]);
    const withdrawn = requested();
    withdrawn.cancel({ actor: customer, now: beforeFirst(24), reason: { code: 'other', note: 'Found someone' } });
    expect(withdrawn.pullEvents()).toMatchObject([{ type: 'BookingStatusChanged', payload: { from: 'quote_requested', to: 'cancelled', cancellation: 'by_customer' } }]);
  });

  it('the provider declines rather than cancels a request; operators and other businesses can’t', () => {
    expect(() => requested().cancel({ actor: owner, now: beforeFirst(24), reason: { text: 'No' } })).toThrow(expect.objectContaining({ code: 'USE_DECLINE' }));
    expect(() => requested().decline({ actor: operator, now: beforeFirst(24), reason: 'No' })).toThrow(ForbiddenError);
    expect(() => requested().decline({ actor: member('admin', { orgId: OTHER_ORG }), now: beforeFirst(24), reason: 'No' })).toThrow(ForbiddenError);
    expect(() => requested().cancel({ actor: otherCustomer, now: beforeFirst(24), reason: { code: 'other' } })).toThrow(ForbiddenError);
  });

  it('auto-cancels 6 hours before the first date if no quote was sent; the reminder says when', () => {
    const b = requested();
    expect(b.autoCancel({ now: ms(beforeFirst(6), -1) })).toBe(false);
    expect(b.remindPending({ now: beforeFirst(12) })).toBe(true);
    expect(b.pullEvents()).toEqual([
      { type: 'BookingPendingReminder', occurredAt: beforeFirst(12), payload: { bookingId: b.snapshot().id, orgId: ORG, type: 'quote', startsAt: firstDay.toISOString(), confirmBy: beforeFirst(6).toISOString() } },
    ]);
    expect(b.autoCancel({ now: beforeFirst(6) })).toBe(true);
    expect(b.pullEvents()).toMatchObject([{ payload: { from: 'quote_requested', to: 'cancelled', cancellation: 'auto_cancelled', actorKind: 'system' } }]);
    expect(b.remindPending({ now: beforeFirst(5) })).toBe(false);
  });

  it('the customer edits the whole brief while Quote requested; new dates move the deadline', () => {
    const b = requested();
    const later = { startsAt: new Date('2027-01-15T17:00:00Z'), endsAt: new Date('2027-01-16T17:00:00Z') };
    b.editBrief({ actor: customer, now: beforeFirst(24), brief: brief({ startDate: '2027-01-16', days: 1, answers: { units: 8 } }), time: later, address: { address: 'Jl. Kenanga 3, Bekasi', details: 'Gate B', lat: -6.25, lng: 106.98 }, notes: null, title: 'New building AC setup' });
    expect(b.snapshot()).toMatchObject({ startsAt: later.startsAt, endsAt: later.endsAt, notes: null, address: { address: 'Jl. Kenanga 3, Bekasi' }, brief: { days: 1, answers: { units: 8 } } });
    expect(b.pullEvents()).toEqual([
      { type: 'QuoteBriefEdited', occurredAt: beforeFirst(24), payload: { bookingId: b.snapshot().id, orgId: ORG, customerId: CUSTOMER, startsAt: later.startsAt.toISOString(), datesChanged: true } },
    ]);
    expect(b.pullHistory()).toEqual([]);
    expect(b.pullBriefWrite()).toBe(true);
    expect(b.pullBriefWrite()).toBe(false);
  });

  it('an edit keeping the dates says so; new dates must still be more than 6 hours away', () => {
    const b = requested();
    b.editBrief({ actor: customer, now: beforeFirst(24), brief: brief({ answers: { units: 13 } }), time: { startsAt: firstDay, endsAt: lastEnd }, address: request().address, notes: 'x', title: 'New building AC setup' });
    expect(b.pullEvents()).toMatchObject([{ payload: { datesChanged: false } }]);
    const soon = { startsAt: new Date('2027-01-07T17:00:00Z'), endsAt: new Date('2027-01-08T17:00:00Z') };
    expect(() =>
      requested().editBrief({ actor: customer, now: new Date('2027-01-07T12:00:00Z'), brief: brief({ startDate: '2027-01-08', days: 1 }), time: soon, address: request().address, notes: null, title: 'x' }),
    ).toThrow(expect.objectContaining({ code: 'QUOTE_DATE_NOT_OFFERED' }));
  });

  it('only the customer edits, and only while Quote requested', () => {
    const edit = (b: Booking, actor: BookingActor) => b.editBrief({ actor, now: beforeFirst(24), brief: brief(), time: { startsAt: firstDay, endsAt: lastEnd }, address: request().address, notes: null, title: 'x' });
    expect(() => edit(requested(), admin)).toThrow(ForbiddenError);
    expect(() => edit(requested(), otherCustomer)).toThrow(ForbiddenError);
    const cancelled = requested();
    cancelled.cancel({ actor: customer, now: beforeFirst(30), reason: { code: 'other' } });
    expect(() => edit(cancelled, customer)).toThrow(expect.objectContaining({ code: 'BRIEF_LOCKED' }));
    expect(() => edit(pending(), customer)).toThrow(expect.objectContaining({ code: 'BRIEF_LOCKED' }));
  });

  it('a Book Now booking can’t be declined as a quote: the old rules hold', () => {
    expect(pending().snapshot().brief).toBeNull();
  });

  describe('quotes (12.2)', () => {
    // The quote's days: 9 and 10 Jan 2027, 08:00–17:00 WIB.
    const dayStart = new Date('2027-01-09T01:00:00Z');
    const dayEnd = new Date('2027-01-10T10:00:00Z');
    const latest = beforeFirst(6); // 6 hours before 9 Jan 00:00 WIB
    const quote = (o: Partial<QuoteInput> = {}): QuoteInput => ({
      lines: [{ description: 'Install 12 split units', qty: 12, unitPrice: 750_000 }],
      schedule: [
        { date: '2027-01-09', start: '08:00', end: '17:00' },
        { date: '2027-01-10', start: '08:00', end: '17:00' },
      ],
      deposit: { percent: 30 },
      terms: { template: 'standard', body: 'Full refund until 7 days before.' },
      expiresAt: beforeFirst(24),
      ...o,
    });
    const send = (b: Booking, o: { actor?: BookingActor; now?: Date; quote?: Partial<QuoteInput>; latestExpiry?: Date } = {}) =>
      b.sendQuote({ actor: o.actor ?? admin, now: o.now ?? beforeFirst(30), quote: quote(o.quote), time: { startsAt: dayStart, endsAt: dayEnd }, latestExpiry: o.latestExpiry ?? latest });
    const sent = () => {
      const b = requested();
      send(b);
      b.pullEvents();
      b.pullHistory();
      b.pullQuoteWrite();
      return b;
    };

    it('the Owner or an Admin sends a quote: Quote sent, revision 1, its days become the booking’s time and its total the price', () => {
      const b = requested();
      send(b);
      expect(b.snapshot()).toMatchObject({ status: 'quote_sent', startsAt: dayStart, endsAt: dayEnd, allDay: false, quantity: 1, unitPrice: 9_000_000, total: 9_000_000 });
      expect(b.snapshot().quote).toMatchObject({ revision: 1, sentAt: beforeFirst(30), sentBy: admin.kind === 'member' ? admin.userId : '', expiresAt: beforeFirst(24), deposit: { percent: 30 } });
      expect(b.pullHistory()).toMatchObject([{ from: 'quote_requested', to: 'quote_sent', actorKind: 'member' }]);
      expect(b.pullEvents().map((e) => e.type)).toEqual(['BookingStatusChanged', 'QuoteSent']);
      expect(b.pullQuoteWrite()).toBe(true);
      expect(b.pullQuoteWrite()).toBe(false);
    });

    it('the total counts the admin fee once unless waived', () => {
      const b = requested({ adminFee: { amount: 5_000, waived: false } });
      send(b);
      expect(b.snapshot().total).toBe(9_005_000);
    });

    it('a revision replaces it while Quote sent: next revision, its own expiry, no status change', () => {
      const b = sent();
      send(b, { now: beforeFirst(28), quote: { lines: [{ description: 'Install 10 split units', qty: 10, unitPrice: 750_000 }], deposit: null, expiresAt: beforeFirst(10) } });
      expect(b.snapshot()).toMatchObject({ status: 'quote_sent', total: 7_500_000, quote: { revision: 2, deposit: null, expiresAt: beforeFirst(10) } });
      expect(b.pullHistory()).toEqual([]);
      expect(b.pullEvents()).toMatchObject([{ type: 'QuoteSent', payload: { revision: 2, expiresAt: beforeFirst(10).toISOString(), total: 7_500_000 } }]);
    });

    it('only the business’s Owner or Admins; only while Quote requested or Quote sent', () => {
      expect(() => send(requested(), { actor: operator })).toThrow(ForbiddenError);
      expect(() => send(requested(), { actor: customer })).toThrow(ForbiddenError);
      expect(() => send(requested(), { actor: member('admin', { orgId: OTHER_ORG }) })).toThrow(ForbiddenError);
      const gone = requested();
      gone.cancel({ actor: customer, now: beforeFirst(40), reason: { code: 'changed_plans' } });
      expect(() => send(gone)).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
    });

    it('a request gets its first quote only until its cutoff (6 hours before the first requested date)', () => {
      expect(() => send(requested(), { now: beforeFirst(6) })).toThrow(expect.objectContaining({ code: 'QUOTE_TOO_LATE' }));
      expect(() => send(requested(), { now: ms(beforeFirst(6), -1), quote: { expiresAt: ms(beforeFirst(6), 0) } })).not.toThrow();
    });

    it('the expiry: after now and no later than 6 hours before the first day', () => {
      expect(() => send(requested(), { quote: { expiresAt: ms(latest, 1) } })).toThrow(expect.objectContaining({ code: 'QUOTE_EXPIRY_INVALID', details: { latest: latest.toISOString() } }));
      expect(() => send(requested(), { quote: { expiresAt: latest } })).not.toThrow();
      expect(() => send(requested(), { quote: { expiresAt: beforeFirst(30) } })).toThrow(expect.objectContaining({ code: 'QUOTE_EXPIRY_INVALID' }));
      expect(() => send(sent(), { now: beforeFirst(5), latestExpiry: beforeFirst(6), quote: { expiresAt: beforeFirst(4) } })).toThrow(expect.objectContaining({ code: 'QUOTE_SCHEDULE_INVALID' }));
    });

    it('something to pay, at most Rp 1.000.000.000', () => {
      expect(() => send(requested(), { quote: { lines: [{ description: 'Free survey', qty: 1, unitPrice: 0 }] } })).toThrow(expect.objectContaining({ code: 'QUOTE_EMPTY' }));
      const big = [1, 2].map((i) => ({ description: `Part ${i}`, qty: 999, unitPrice: 1_000_000 }));
      expect(() => send(requested(), { quote: { lines: big } })).toThrow(expect.objectContaining({ code: 'QUOTE_TOO_LARGE' }));
    });

    it('an unanswered quote expires at its expiry (system), not before; a newer revision moves it', () => {
      const b = sent();
      expect(b.expireQuote({ now: ms(beforeFirst(24), -1) })).toBe(false);
      expect(b.expireQuote({ now: beforeFirst(24) })).toBe(true);
      expect(b.snapshot().status).toBe('expired');
      expect(b.pullHistory()).toMatchObject([{ from: 'quote_sent', to: 'expired', actorKind: 'system' }]);
      expect(b.expireQuote({ now: beforeFirst(23) })).toBe(false);
      expect(requested().expireQuote({ now: beforeFirst(1) })).toBe(false);
    });

    describe('accept and deposit (12.3)', () => {
      const latestDeposit = latest; // 6 hours before the first day (00:00 on the provider's calendar)
      const accept = (b: Booking, o: { actor?: BookingActor; now?: Date; revision?: number } = {}) =>
        b.acceptQuote({ actor: o.actor ?? customer, now: o.now ?? beforeFirst(26), revision: o.revision ?? 1, latestDeposit });
      const withDeposit = (now = beforeFirst(48)) => {
        const b = requested();
        send(b, { now: beforeFirst(60), quote: { expiresAt: beforeFirst(30) } });
        accept(b, { now });
        b.pullEvents();
        b.pullHistory();
        b.pullQuoteWrite();
        b.pullDepositWrite();
        return b;
      };
      const proofIn = (b: Booking, now = beforeFirst(40)) => {
        b.depositProofSubmitted({ actor: customer, now });
        b.pullEvents();
        b.pullDepositWrite();
        return b;
      };

      it('QT-08: no deposit → Booked by the customer', () => {
        const b = sent();
        send(b, { now: beforeFirst(29), quote: { deposit: null } });
        b.pullEvents();
        accept(b, { revision: 2 });
        expect(b.snapshot()).toMatchObject({ status: 'booked', deposit: null });
        expect(b.pullHistory()).toMatchObject([{ from: 'quote_sent', to: 'booked', actorKind: 'customer', actorId: CUSTOMER }]);
        expect(b.pullEvents().map((e) => e.type)).toEqual(['BookingStatusChanged']);
      });

      it('QT-09: with a deposit → Deposit due: the amount, due in 24 hours or 6 hours before the first day, whichever is first', () => {
        const b = sent();
        accept(b, { now: beforeFirst(48) });
        expect(b.snapshot()).toMatchObject({ status: 'deposit_due', deposit: { amount: 2_700_000, dueBy: beforeFirst(24), latest: latestDeposit, proofAt: null, paidAt: null } });
        expect(b.pullEvents()).toMatchObject([{ type: 'BookingStatusChanged', payload: { from: 'quote_sent', to: 'deposit_due' } }, { type: 'DepositDue', payload: { amount: 2_700_000, dueBy: beforeFirst(24).toISOString() } }]);
        expect(b.pullDepositWrite()).toBe(true);
        expect(b.pullDepositWrite()).toBe(false);
        const late = requested();
        send(late, { quote: { expiresAt: latestDeposit } });
        accept(late, { now: beforeFirst(20) });
        expect(late.snapshot().deposit?.dueBy).toEqual(latestDeposit);
      });

      it('only the booking’s customer, only the latest revision, only before its expiry, only while Quote sent', () => {
        expect(code(() => accept(sent(), { actor: otherCustomer }))).toBe('FORBIDDEN');
        expect(code(() => accept(sent(), { actor: admin }))).toBe('FORBIDDEN');
        const revised = sent();
        send(revised, { now: beforeFirst(29) });
        expect(() => accept(revised, { revision: 1 })).toThrow(expect.objectContaining({ code: 'QUOTE_REVISION_STALE', details: { latest: 2 } }));
        expect(code(() => accept(sent(), { now: beforeFirst(24) }))).toBe('QUOTE_EXPIRED');
        expect(() => accept(sent(), { now: ms(beforeFirst(24), -1) })).not.toThrow();
        expect(code(() => requested().acceptQuote({ actor: customer, now: beforeFirst(30), revision: 1, latestDeposit }))).toBe('INVALID_TRANSITION');
      });

      it('the customer’s proof pauses the deadline: one at a time, not after the deadline', () => {
        const b = withDeposit();
        expect(code(() => b.depositProofSubmitted({ actor: otherCustomer, now: beforeFirst(40) }))).toBe('FORBIDDEN');
        expect(code(() => withDeposit().depositProofSubmitted({ actor: customer, now: beforeFirst(24) }))).toBe('DEPOSIT_OVERDUE');
        b.depositProofSubmitted({ actor: customer, now: beforeFirst(40) });
        expect(b.snapshot().deposit).toMatchObject({ proofAt: beforeFirst(40) });
        expect(b.pullDepositWrite()).toBe(true);
        expect(code(() => b.depositProofSubmitted({ actor: customer, now: beforeFirst(39) }))).toBe('DEPOSIT_PROOF_WAITING');
        expect(b.expireDeposit({ now: beforeFirst(10) })).toBe(false);
        expect(b.remindDeposit({ now: beforeFirst(30) })).toBe(false);
      });

      it('QT-10: a rejected proof: pay again by the later of the old deadline and 6 hours from now, capped; past the cap it cancels', () => {
        const b = proofIn(withDeposit());
        expect(b.depositRejected({ now: beforeFirst(39) })).toBe('due');
        expect(b.snapshot().deposit).toMatchObject({ proofAt: null, dueBy: beforeFirst(24) });
        expect(b.pullEvents()).toMatchObject([{ type: 'DepositDue', payload: { dueBy: beforeFirst(24).toISOString() } }]);
        proofIn(b, beforeFirst(26));
        expect(b.depositRejected({ now: beforeFirst(25) })).toBe('due');
        expect(b.snapshot().deposit?.dueBy).toEqual(beforeFirst(19));

        const cut = proofIn(withDeposit(), beforeFirst(30));
        expect(cut.depositRejected({ now: beforeFirst(6) })).toBe('cancelled');
        expect(cut.snapshot().status).toBe('cancelled');
        expect(cut.pullHistory()).toMatchObject([{ from: 'deposit_due', to: 'cancelled', actorKind: 'system' }]);
        expect(code(() => withDeposit().depositRejected({ now: beforeFirst(39) }))).toBe('INVALID_TRANSITION');
      });

      it('QT-09: the Owner or an Admin confirms the proof → Booked, paid', () => {
        const b = proofIn(withDeposit());
        expect(code(() => b.confirmDeposit({ actor: operator, now: beforeFirst(39) }))).toBe('FORBIDDEN');
        b.confirmDeposit({ actor: owner, now: beforeFirst(39) });
        expect(b.snapshot()).toMatchObject({ status: 'booked', deposit: { paidAt: beforeFirst(39) } });
        expect(b.pullHistory()).toMatchObject([{ from: 'deposit_due', to: 'booked', actorKind: 'member' }]);
        expect(code(() => withDeposit().confirmDeposit({ actor: owner, now: beforeFirst(39) }))).toBe('INVALID_TRANSITION');
      });

      it('no proof by the deadline: auto-cancelled (system); reminders only while due', () => {
        const b = withDeposit();
        expect(b.remindDeposit({ now: beforeFirst(36) })).toBe(true);
        expect(b.pullEvents()).toMatchObject([{ type: 'DepositReminderDue', payload: { dueBy: beforeFirst(24).toISOString(), amount: 2_700_000 } }]);
        expect(b.remindDeposit({ now: beforeFirst(24) })).toBe(false);
        expect(b.expireDeposit({ now: ms(beforeFirst(24), -1) })).toBe(false);
        expect(b.expireDeposit({ now: beforeFirst(24) })).toBe(true);
        expect(b.snapshot().status).toBe('cancelled');
        expect(b.pullEvents()).toMatchObject([{ type: 'BookingStatusChanged', payload: { from: 'deposit_due', to: 'cancelled', cancellation: 'auto_cancelled' } }]);
        expect(b.expireDeposit({ now: beforeFirst(23) })).toBe(false);
      });

      it('Deposit due: the customer or the Owner or an Admin cancels until a proof is sent; once paid it is locked', () => {
        const mine = withDeposit();
        mine.cancel({ actor: customer, now: beforeFirst(40), reason: { code: 'changed_plans' } });
        expect(mine.pullEvents()).toMatchObject([{ payload: { to: 'cancelled', cancellation: 'by_customer' } }]);
        const theirs = withDeposit();
        theirs.cancel({ actor: admin, now: beforeFirst(40), reason: { text: 'Team unavailable' } });
        expect(theirs.pullEvents()).toMatchObject([{ payload: { to: 'cancelled', cancellation: 'by_provider' } }]);
        expect(code(() => proofIn(withDeposit()).cancel({ actor: customer, now: beforeFirst(30), reason: { code: 'changed_plans' } }))).toBe('DEPOSIT_PROOF_WAITING');
        expect(code(() => proofIn(withDeposit()).cancel({ actor: admin, now: beforeFirst(30), reason: { text: 'No' } }))).toBe('DEPOSIT_PROOF_WAITING');
        const paid = proofIn(withDeposit());
        paid.confirmDeposit({ actor: admin, now: beforeFirst(39) });
        expect(code(() => paid.cancel({ actor: customer, now: beforeFirst(30), reason: { code: 'changed_plans' } }))).toBe('DEPOSIT_PAID');
        expect(code(() => paid.cancel({ actor: admin, now: beforeFirst(30), reason: { text: 'No' } }))).toBe('DEPOSIT_PAID');
      });

      it('QT-22: a booked quote without a deposit follows the 2-hour rule before its first day', () => {
        const b = sent();
        send(b, { now: beforeFirst(29), quote: { deposit: null } });
        accept(b, { revision: 2 });
        expect(code(() => b.cancel({ actor: customer, now: ms(dayStart, -2 * 3_600_000), reason: { code: 'changed_plans' } }))).toBe('BOOKING_LOCKED');
        expect(() => b.cancel({ actor: customer, now: ms(dayStart, -2 * 3_600_000 - 1), reason: { code: 'changed_plans' } })).not.toThrow();
      });

      describe('cancel after the deposit, with a refund (12.5)', () => {
        const paid = () => {
          const b = proofIn(withDeposit());
          b.confirmDeposit({ actor: admin, now: beforeFirst(39) });
          b.pullEvents();
          b.pullHistory();
          b.pullDepositWrite();
          return b;
        };
        const deposit = () => paid().snapshot().deposit!.amount;

        it('QT-18: the customer asked: full, partial or none under the terms; the reason is recorded; cancelled by the provider', () => {
          const b = paid();
          const d = b.snapshot().deposit!.amount;
          expect(b.cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'partial', amount: 1_000 }, reason: 'Moved the date' })).toEqual({ amount: 1_000, deposit: d });
          expect(b.snapshot().status).toBe('cancelled');
          expect(b.pullHistory()).toMatchObject([{ from: 'booked', to: 'cancelled', actorKind: 'member', actorRole: 'admin', reason: 'Moved the date' }]);
          expect(b.pullEvents()).toMatchObject([{ type: 'BookingStatusChanged', payload: { to: 'cancelled', cancellation: 'by_provider', refund: { amount: 1_000, askedBy: 'customer' } } }]);
          expect(paid().cancelWithRefund({ actor: owner, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'full' }, reason: 'x' }).amount).toBe(d);
          expect(paid().cancelWithRefund({ actor: owner, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'none' }, reason: 'x' }).amount).toBe(0);
        });

        it('QT-19: the provider asked (can’t do the job): always the whole deposit', () => {
          expect(paid().cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'provider', refund: null, reason: 'Team sick' }).amount).toBe(deposit());
          // Even if a smaller refund slips past the request schema.
          expect(paid().cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'provider', refund: { kind: 'none' }, reason: 'Team sick' }).amount).toBe(deposit());
        });

        it('a partial refund is below the deposit (the whole of it is a full refund)', () => {
          expect(code(() => paid().cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'partial', amount: deposit() }, reason: 'x' }))).toBe('REFUND_TOO_LARGE');
        });

        it('until the job starts: no 2-hour lock while Booked; never once On progress', () => {
          expect(paid().cancelWithRefund({ actor: admin, now: ms(dayStart, 3_600_000), askedBy: 'customer', refund: { kind: 'none' }, reason: 'x' }).amount).toBe(0);
          const b = paid();
          b.startWork({ actor: member('operator', { assigned: true }), now: dayStart });
          expect(code(() => b.cancelWithRefund({ actor: admin, now: dayStart, askedBy: 'customer', refund: { kind: 'none' }, reason: 'x' }))).toBe('INVALID_TRANSITION');
        });

        it('only the Owner or an Admin; only a quote with its deposit paid', () => {
          expect(code(() => paid().cancelWithRefund({ actor: customer, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'full' }, reason: 'x' }))).toBe('FORBIDDEN');
          expect(code(() => paid().cancelWithRefund({ actor: member('operator', { assigned: true }), now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'full' }, reason: 'x' }))).toBe('FORBIDDEN');
          expect(code(() => withDeposit().cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'customer', refund: { kind: 'full' }, reason: 'x' }))).toBe('DEPOSIT_NOT_PAID');
          const noDeposit = sent();
          send(noDeposit, { now: beforeFirst(29), quote: { deposit: null } });
          accept(noDeposit, { revision: 2 });
          expect(code(() => noDeposit.cancelWithRefund({ actor: admin, now: beforeFirst(20), askedBy: 'customer', refund: { kind: 'full' }, reason: 'x' }))).toBe('DEPOSIT_NOT_PAID');
        });

        it('a reason is required', () => {
          expect(code(() => paid().cancelWithRefund({ actor: admin, now: beforeFirst(30), askedBy: 'provider', refund: null, reason: '  ' }))).toBe('REASON_REQUIRED');
        });
      });
    });

    describe('the job with its person in charge (12.4)', () => {
      const pic = member('operator', { assigned: true });
      // The last day, 10 Jan, starts at 00:00 WIB = 9 Jan 17:00 UTC.
      const lastDay = new Date('2027-01-09T17:00:00Z');
      const booked = () => {
        const b = sent();
        send(b, { now: beforeFirst(29), quote: { deposit: null } });
        b.acceptQuote({ actor: customer, now: beforeFirst(26), revision: 2, latestDeposit: latest });
        b.pullEvents();
        b.pullHistory();
        return b;
      };
      const started = () => {
        const b = booked();
        b.startWork({ actor: pic, now: dayStart });
        b.pullEvents();
        b.pullHistory();
        return b;
      };

      it('QT-15: the PIC starts from 2 hours before the first day’s start (no trip): Booked → On progress; a late start too', () => {
        expect(() => booked().startWork({ actor: pic, now: ms(dayStart, -2 * 3_600_000 - 1) })).toThrow(
          expect.objectContaining({ code: 'START_TOO_EARLY', details: { opensAt: ms(dayStart, -2 * 3_600_000).toISOString() } }),
        );
        const b = booked();
        b.startWork({ actor: pic, now: ms(dayStart, -2 * 3_600_000) });
        expect(b.snapshot().status).toBe('on_progress');
        expect(b.pullHistory()).toMatchObject([{ from: 'booked', to: 'on_progress', actorKind: 'member' }]);
        expect(() => booked().startWork({ actor: pic, now: ms(dayStart, 30 * 3_600_000) })).not.toThrow();
      });

      it('only the PIC starts it: not the Owner or an Admin who isn’t in charge, nor another operator', () => {
        expect(code(() => booked().startWork({ actor: admin, now: dayStart }))).toBe('FORBIDDEN');
        expect(code(() => booked().startWork({ actor: owner, now: dayStart }))).toBe('FORBIDDEN');
        expect(code(() => booked().startWork({ actor: member('operator'), now: dayStart }))).toBe('FORBIDDEN');
      });

      it('QT-13: the PIC reminder while Booked with nobody in charge, before the first day starts; quiet otherwise', () => {
        const b = booked();
        expect(b.remindPic({ now: beforeFirst(2), hasPic: false })).toBe(true);
        expect(b.pullEvents()).toEqual([{ type: 'PicReminderDue', occurredAt: beforeFirst(2), payload: { bookingId: b.snapshot().id, orgId: ORG, startsAt: dayStart.toISOString() } }]);
        expect(booked().remindPic({ now: beforeFirst(2), hasPic: true })).toBe(false);
        expect(booked().remindPic({ now: dayStart, hasPic: false })).toBe(false);
        expect(started().remindPic({ now: beforeFirst(2), hasPic: false })).toBe(false);
      });

      it('finished not before the last day (00:00 on the provider’s calendar), by the PIC, the Owner or an Admin', () => {
        expect(() => started().finish({ actor: pic, now: ms(lastDay, -1), finishOpensAt: lastDay })).toThrow(
          expect.objectContaining({ code: 'FINISH_TOO_EARLY', details: { opensAt: lastDay.toISOString() } }),
        );
        const b = started();
        b.finish({ actor: pic, now: lastDay, finishOpensAt: lastDay });
        expect(b.snapshot().status).toBe('finished');
        expect(() => started().finish({ actor: admin, now: lastDay, finishOpensAt: lastDay })).not.toThrow();
        expect(() => started().finish({ actor: pic, now: lastDay })).toThrow('finishOpensAt');
      });
    });
  });

});
