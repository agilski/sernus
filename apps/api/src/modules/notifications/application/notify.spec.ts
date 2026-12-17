import { beforeEach, describe, expect, it } from 'vitest';
import { FakeNotificationFacts, FakeNotificationSignal, InMemoryNotifications } from '../../../../test/fakes/notifications.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { NotifyUseCase, type IncomingEvent } from './notify.js';

const ORG = '0190a000-0000-7000-8000-0000000000c1';
const BOOKING = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-0000000000d1';
const OPERATOR = '0190a000-0000-7000-8000-0000000000e1';
const OP_MEMBER = '0190a000-0000-7000-8000-0000000000e9';
const ADMIN = '0190a000-0000-7000-8000-0000000000f1';
const PAYMENT = '0190a000-0000-7000-8000-0000000000a1';
const CONVERSATION = '0190a000-0000-7000-8000-0000000000a3';
const NOW = new Date('2026-12-17T03:00:00.000Z');

let n = 0;
const event = (type: string, payload: Record<string, unknown>): IncomingEvent => ({ eventId: `0190a000-0000-7000-8000-${String(++n).padStart(12, '0')}`, type, payload, occurredAt: NOW.toISOString() });

describe('NotifyUseCase: an event becomes lines (roadmap 10.1)', () => {
  let store: InMemoryNotifications;
  let facts: FakeNotificationFacts;
  let signal: FakeNotificationSignal;
  let notify: NotifyUseCase;

  beforeEach(() => {
    store = new InMemoryNotifications();
    facts = new FakeNotificationFacts();
    signal = new FakeNotificationSignal();
    notify = new NotifyUseCase(store, facts, signal, new FakeClock(NOW));
    facts.bookings.set(BOOKING, {
      bookingId: BOOKING,
      orgId: ORG,
      customerId: CUSTOMER,
      referenceNo: 'SRN-2612-0001',
      serviceTitle: 'AC cleaning',
      startsAt: '2026-12-20T03:00:00.000Z',
      allDay: false,
      timeZone: 'Asia/Jakarta',
      businessName: 'AC Teknik Jaya',
      customerName: 'Tara',
    });
    facts.people.set(OPERATOR, 'Agus').set(ADMIN, 'Dewi').set(CUSTOMER, 'Tara');
    facts.operators.set(BOOKING, { userId: OPERATOR, name: 'Agus' });
    facts.members.set(`${ORG}:${OP_MEMBER}`, OPERATOR);
    facts.businesses.set(ORG, 'AC Teknik Jaya');
  });

  const status = (from: string | null, to: string, more: Record<string, unknown> = {}) =>
    event('BookingStatusChanged', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, referenceNo: 'SRN-2612-0001', type: 'standard', from, to, actorKind: 'member', actorId: ADMIN, actorRole: 'admin', cancellation: null, ...more });

  it('looks up the booking, names and operator, stores the lines and tells open apps', async () => {
    await notify.handle(event('BookingCreated', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, type: 'standard' }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.kind])).toEqual([[`m:${ORG}`, 'booking_to_accept', 'action']]);
    expect(store.rows[0]!.facts).toMatchObject({ customer: 'Tara', service: 'AC cleaning', ref: 'SRN-2612-0001' });
    expect(store.rows[0]!.createdAt).toEqual(NOW);
    expect(signal.sent.map((r) => r.type)).toEqual(['booking_to_accept']);

    await notify.handle(status('booked', 'on_the_way', { actorId: OPERATOR, actorRole: 'operator' }));
    expect(store.rows.find((r) => r.type === 'team_job_on_the_way')).toMatchObject({ actorUserId: OPERATOR, facts: { operator: 'Agus' } });
  });

  it('handles each event once, whatever the redeliveries', async () => {
    const created = event('BookingCreated', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, type: 'standard' });
    await notify.handle(created);
    await notify.handle(created);
    expect(store.rows).toHaveLength(1);
    expect(signal.sent).toHaveLength(1);
  });

  it('a Needs action item whose work was done first never opens', async () => {
    await notify.handle(event('PaymentConfirmed', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'bank_transfer', amount: 250_000 }));
    await notify.handle(event('PaymentSubmitted', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'bank_transfer', amount: 250_000 }));
    expect(store.rows.filter((r) => r.type === 'proof_to_confirm')).toEqual([]);
  });

  it('cash goes to the member on the job; the assignment event names the member', async () => {
    await notify.handle(event('PaymentSubmitted', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'cash', amount: 250_000 }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([[`u:${OPERATOR}`, 'cash_to_confirm']]);
    await notify.handle(event('OperatorAssigned', { orgId: ORG, bookingId: BOOKING, memberId: OP_MEMBER, previousMemberId: null, assignedBy: ADMIN }));
    expect(store.rows.at(-1)).toMatchObject({ recipientKey: `u:${OPERATOR}`, type: 'new_job', key: `newjob:${BOOKING}:${OPERATOR}` });
  });

  it('chat refreshes one line per conversation', async () => {
    const message = (senderId: string, senderRole: string) => event('MessageSent', { messageId: ADMIN, conversationId: CONVERSATION, orgId: ORG, customerId: CUSTOMER, senderId, senderRole, kind: 'text' });
    await notify.handle(message(CUSTOMER, 'customer'));
    await notify.handle(message(CUSTOMER, 'customer'));
    expect(store.rows.filter((r) => r.type === 'chat_message')).toHaveLength(1);
    expect(store.rows[0]!.facts).toEqual({ from: 'Tara' });
    expect(signal.sent).toHaveLength(2);
    await notify.handle(message(ADMIN, 'admin'));
    expect(store.rows.find((r) => r.recipientKey === `u:${CUSTOMER}`)).toMatchObject({ facts: { from: 'AC Teknik Jaya' } });
  });

  it('day off and team events name the member', async () => {
    await notify.handle(event('DayOffRequested', { orgId: ORG, requestId: PAYMENT, memberId: OP_MEMBER, dates: ['2026-12-24'], requestedBy: OPERATOR }));
    expect(store.rows[0]).toMatchObject({ recipientKey: `m:${ORG}`, type: 'day_off_to_answer', actorUserId: OPERATOR, facts: { name: 'Agus' } });
    await notify.handle(event('DayOffDeclined', { orgId: ORG, requestId: PAYMENT, memberId: OP_MEMBER, dates: ['2026-12-24'], by: ADMIN }));
    expect(store.rows[0]!.resolvedAt).toEqual(NOW);
    expect(store.rows[1]).toMatchObject({ recipientKey: `u:${OPERATOR}`, type: 'days_off_declined' });
    await notify.handle(event('MemberJoined', { orgId: ORG, memberId: OP_MEMBER, userId: OPERATOR, role: 'operator' }));
    expect(store.rows[2]).toMatchObject({ type: 'member_joined', facts: { name: 'Agus', role: 'operator' } });
  });

  it('a booking it can’t find (deleted, or a race with a rollback) is skipped, not retried forever', async () => {
    facts.bookings.clear();
    await notify.handle(status('pending', 'booked'));
    expect(store.rows).toEqual([]);
  });

  it('events it doesn’t know are ignored', async () => {
    await notify.handle(event('SlotHeld', { bookingId: BOOKING }));
    expect(store.rows).toEqual([]);
  });
});
