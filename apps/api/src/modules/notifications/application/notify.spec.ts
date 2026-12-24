import { beforeEach, describe, expect, it } from 'vitest';
import { FakeNotificationFacts, FakeNotificationSignal, InMemoryNotifications } from '../../../../test/fakes/notifications.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { NOTIFY_EVENTS, NotifyUseCase, type IncomingEvent } from './notify.js';
import type { Pushes } from './pushes.js';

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
  let queued: { type: string; nudge: boolean; eventId: string }[];

  beforeEach(() => {
    store = new InMemoryNotifications();
    facts = new FakeNotificationFacts();
    signal = new FakeNotificationSignal();
    queued = [];
    const pushes = { queue: async (items: { row: { type: string }; nudge: boolean }[], eventId: string) => void queued.push(...items.map((i) => ({ type: i.row.type, nudge: i.nudge, eventId }))) };
    notify = new NotifyUseCase(store, facts, signal, pushes as unknown as Pushes, new FakeClock(NOW));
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

  it('review events become the provider’s and the customer’s lines (11.1)', async () => {
    const REVIEW = '0190a000-0000-7000-8000-0000000000a9';
    const ids = { reviewId: REVIEW, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER };
    await notify.handle(event('ReviewPosted', { ...ids, rating: 5 }));
    await notify.handle(event('ReviewEdited', { ...ids, rating: 4, replied: false }));
    await notify.handle(event('ReviewReplied', { ...ids, by: ADMIN }));
    await notify.handle(event('ReviewEdited', { ...ids, rating: 3, replied: true }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type])).toEqual([
      [`m:${ORG}`, 'new_review', 'review'],
      [`u:${CUSTOMER}`, 'review_replied', 'booking'],
      [`m:${ORG}`, 'review_edited', 'review'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ rating: 5, customer: 'Tara' });
  });

  it('reports (13.1): Sernus’s messages, the refund request and its proof, the reopened invoice', async () => {
    const REPORT = '0190a000-0000-7000-8000-0000000000aa';
    const REQUEST = '0190a000-0000-7000-8000-0000000000ab';
    const parties = { reportId: REPORT, reference: 'RPT-2701-0001', reason: 'refund_disagreement', reporterId: CUSTOMER, reporterSide: 'customer', orgId: ORG, customerId: null, bookingId: BOOKING };
    const request = { refundRequestId: REQUEST, reportId: REPORT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, amount: 50_000, payBy: '2027-01-07', dueAt: '2027-01-07T17:00:00.000Z' };
    await notify.handle(event('ReportMessageSent', { ...parties, thread: 'counterpart', firstAsk: true }));
    await notify.handle(event('RefundRequested', request));
    await notify.handle(event('RefundRequestReminderDue', { ...request, n: 1 }));
    await notify.handle(event('RefundRequestPaid', { ...request, byProvider: true }));
    await notify.handle(event('ReportResolved', { ...parties, counterpartAsked: true }));
    await notify.handle(event('ReportPaymentAction', { ...parties, action: 'ask_to_pay' }));
    await notify.handle(event('InvoiceReopened', { invoiceId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([
      [`m:${ORG}`, 'report_action'],
      [`m:${ORG}`, 'refund_requested'],
      [`u:${CUSTOMER}`, 'report_refund_sent'],
      [`u:${CUSTOMER}`, 'report_resolved'],
      [`m:${ORG}`, 'report_resolved'],
      [`u:${CUSTOMER}`, 'pay_by_transfer'],
      [`u:${CUSTOMER}`, 'invoice_reopened'],
      [`m:${ORG}`, 'invoice_to_fix'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ report: 'RPT-2701-0001', business: 'AC Teknik Jaya' });
    expect(store.rows[1]!.facts).toMatchObject({ amount: 50_000, day: '2027-01-07', customer: 'Tara' });
    expect(store.rows.filter((r) => r.kind === 'action' && r.type !== 'invoice_to_fix').every((r) => r.resolvedAt !== null)).toBe(true);
    expect(queued.filter((q) => q.type === 'refund_requested').map((q) => q.nudge)).toEqual([false, true]);
  });

  it('statements (13.2): due, reminded, proof sent, rejected (a new round), paid', async () => {
    const STATEMENT = '0190a000-0000-7000-8000-0000000000ac';
    const ids = { statementId: STATEMENT, orgId: ORG, reference: 'ADM-2612-0001' };
    await notify.handle(event('StatementIssued', { ...ids, round: 0, month: '2026-12', amountDue: 25_000, dueOn: '2027-01-15', waived: false }));
    await notify.handle(event('StatementReminderDue', { ...ids, round: 0, dueOn: '2027-01-15', n: 1, manual: false }));
    await notify.handle(event('StatementProofSent', { ...ids, round: 0, by: ADMIN }));
    await notify.handle(event('StatementProofRejected', { ...ids, round: 1, overdue: false }));
    await notify.handle(event('StatementPaid', { ...ids, round: 1, amountDue: 25_000 }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type])).toEqual([
      [`m:${ORG}`, 'statement_to_pay', 'statement'],
      [`m:${ORG}`, 'statement_proof_rejected', 'statement'],
      [`m:${ORG}`, 'statement_paid', 'statement'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ ref: 'ADM-2612-0001', amount: 25_000, day: '2027-01-15', month: '2026-12' });
    expect(store.rows.filter((r) => r.kind === 'action').every((r) => r.resolvedAt !== null)).toBe(true);
    expect(queued.filter((q) => q.type === 'statement_to_pay').map((q) => q.nudge)).toEqual([false, true]);
  });

  it('suspension (13.3): the reason is looked up when the line is written (it stays off the event)', async () => {
    facts.suspensions.set(ORG, 'Fake reviews');
    await notify.handle(event('ProviderSuspended', { orgId: ORG, by: ADMIN }));
    await notify.handle(event('ProviderReinstated', { orgId: ORG, by: ADMIN }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type])).toEqual([
      [`m:${ORG}`, 'business_suspended', 'business'],
      [`m:${ORG}`, 'business_reinstated', 'business'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ reason: 'Fake reviews' });
  });

  it('customer sanctions (13.3): warned, banned, unbanned reach the customer; the note stays off the line', async () => {
    const WARNING = '0190a000-0000-7000-8000-0000000000ad';
    await notify.handle(event('CustomerWarned', { userId: CUSTOMER, warningId: WARNING, reason: 'no_shows', hasNote: false }));
    await notify.handle(event('CustomerBanned', { userId: CUSTOMER, reason: 'abusive_behaviour', hasNote: true }));
    await notify.handle(event('CustomerUnbanned', { userId: CUSTOMER }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type, r.link.id])).toEqual([
      [`u:${CUSTOMER}`, 'account_warned', 'account', CUSTOMER],
      [`u:${CUSTOMER}`, 'account_banned', 'account', CUSTOMER],
      [`u:${CUSTOMER}`, 'account_unbanned', 'account', CUSTOMER],
    ]);
    expect(store.rows[0]!.facts).toEqual({ sanctionReason: 'no_shows', hasNote: false });
    expect(store.rows[1]!.facts).toEqual({ sanctionReason: 'abusive_behaviour', hasNote: true });
    expect(queued.map((q) => q.type)).toEqual(['account_warned', 'account_banned', 'account_unbanned']);
  });

  it('payment method re-review (13.3): approved and rejected reach the Owner and Admins, pushed', async () => {
    await notify.handle(event('PaymentMethodApproved', { orgId: ORG, methodId: PAYMENT, kind: 'bank', by: ADMIN }));
    await notify.handle(event('PaymentMethodRejected', { orgId: ORG, methodId: PAYMENT, kind: 'qris', reason: 'qris_unreadable', hasNote: true, by: ADMIN }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type])).toEqual([
      [`m:${ORG}`, 'payment_method_approved', 'payment_methods'],
      [`m:${ORG}`, 'payment_method_rejected', 'payment_methods'],
    ]);
    expect(store.rows[0]!.facts).toEqual({ methodKind: 'bank' });
    expect(store.rows[1]!.facts).toEqual({ methodKind: 'qris', paymentRejectReason: 'qris_unreadable', hasNote: true });
    expect(queued.map((q) => q.type)).toEqual(['payment_method_approved', 'payment_method_rejected']);
  });

  it('"Other" suggestions (13.3): merged and declined reach the Owner and Admins, pushed', async () => {
    await notify.handle(event('CategorySuggestionMerged', { orgId: ORG, categoryId: PAYMENT, by: ADMIN }));
    await notify.handle(event('CategorySuggestionDeclined', { orgId: ORG, reason: 'unclear', by: ADMIN }));
    expect(store.rows.map((r) => [r.recipientKey, r.type, r.link.type, r.facts])).toEqual([
      [`m:${ORG}`, 'category_suggestion_merged', 'business', {}],
      [`m:${ORG}`, 'category_suggestion_declined', 'business', { suggestionDeclineReason: 'unclear' }],
    ]);
    expect(queued.map((q) => q.type)).toEqual(['category_suggestion_merged', 'category_suggestion_declined']);
  });

  it('a deposit (12.3): the reminder reaches the customer; a confirmed deposit says so', async () => {
    const ids = { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER };
    await notify.handle(event('DepositReminderDue', { ...ids, amount: 900_000, dueBy: '2026-12-18T03:00:00.000Z' }));
    await notify.handle(event('PaymentConfirmed', { ...ids, paymentId: PAYMENT, purpose: 'deposit', invoiceId: null, method: 'qris', amount: 900_000 }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([
      [`u:${CUSTOMER}`, 'deposit_reminder'],
      [`u:${CUSTOMER}`, 'payment_confirmed'],
      [`m:${ORG}`, 'payment_received'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ amount: 900_000, until: '2026-12-18T03:00:00.000Z' });
    expect(store.rows[1]!.facts).toMatchObject({ deposit: true });
    expect(NOTIFY_EVENTS).toContain('DepositReminderDue');
  });

  it('12.5: the cancel names the refund; a refund due waits for the managers until the proof, which tells the customer; the invoice asks for the balance', async () => {
    const ids = { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER };
    await notify.handle(status('booked', 'cancelled', { type: 'quote', cancellation: 'by_provider', refund: { amount: 150_000, askedBy: 'customer' } }));
    await notify.handle(event('RefundDue', { ...ids, refundId: PAYMENT, amount: 150_000, dueBy: '2026-12-20T03:00:00.000Z', by: ADMIN }));
    await notify.handle(event('RefundReminderDue', { ...ids, refundId: PAYMENT, amount: 150_000, dueBy: '2026-12-20T03:00:00.000Z', n: 1, overdue: false }));
    await notify.handle(event('RefundRecorded', { ...ids, refundId: PAYMENT, amount: 150_000, by: ADMIN }));
    await notify.handle(event('InvoiceIssued', { ...ids, invoiceId: PAYMENT, total: 500_000, balance: 350_000 }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([
      [`u:${CUSTOMER}`, 'booking_cancelled_refund'],
      [`u:${OPERATOR}`, 'job_cancelled'],
      [`m:${ORG}`, 'team_booking_cancelled'],
      [`m:${ORG}`, 'refund_due'],
      [`u:${CUSTOMER}`, 'refund_sent'],
      [`u:${CUSTOMER}`, 'invoice_ready'],
    ]);
    expect(store.rows[0]!.facts).toMatchObject({ amount: 150_000 });
    expect(store.rows.find((r) => r.type === 'refund_due')!.resolvedAt).not.toBeNull();
    expect(store.rows.at(-1)!.facts).toMatchObject({ amount: 350_000 });
    expect(queued.filter((q) => q.type === 'refund_due').map((q) => q.nudge)).toEqual([false, true]);
    expect(NOTIFY_EVENTS).toEqual(expect.arrayContaining(['RefundDue', 'RefundReminderDue', 'RefundRecorded']));
  });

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

  it('12.4: PicAssigned names the PIC; the PIC reminder pushes once when new and again on the second reminder', async () => {
    await notify.handle(event('PicAssigned', { orgId: ORG, bookingId: BOOKING, assignmentId: PAYMENT, memberId: OP_MEMBER, previousMemberId: null, assignedBy: ADMIN, reason: 'assigned' }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([
      [`u:${OPERATOR}`, 'pic_new'],
      [`u:${CUSTOMER}`, 'pic_assigned'],
      [`m:${ORG}`, 'team_pic_assigned'],
    ]);
    expect(store.rows[1]!.facts).toMatchObject({ name: 'Agus' });
    expect(store.rows[2]).toMatchObject({ actorUserId: ADMIN });

    const other = new InMemoryNotifications();
    queued = [];
    const pushes = { queue: async (items: { row: { type: string }; nudge: boolean }[]) => void queued.push(...items.map((i) => ({ type: i.row.type, nudge: i.nudge, eventId: '' }))) };
    const fresh = new NotifyUseCase(other, facts, signal, pushes as unknown as Pushes, new FakeClock(NOW));
    const reminder = { bookingId: BOOKING, orgId: ORG, startsAt: '2026-12-20T03:00:00.000Z' };
    await fresh.handle(event('PicReminderDue', reminder));
    await fresh.handle(event('PicReminderDue', reminder));
    expect(other.rows.map((r) => [r.recipientKey, r.type, r.kind])).toEqual([[`m:${ORG}`, 'pic_missing', 'action']]);
    expect(queued.map((q) => [q.type, q.nudge])).toEqual([
      ['pic_missing', false],
      ['pic_missing', true],
    ]);
    expect(NOTIFY_EVENTS).toEqual(expect.arrayContaining(['PicAssigned', 'PicReminderDue']));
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

  it('every new line is handed to push with its event (10.2)', async () => {
    const created = event('BookingCreated', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, type: 'standard' });
    await notify.handle(created);
    await notify.handle(created);
    expect(queued).toEqual([{ type: 'booking_to_accept', nudge: false, eventId: created.eventId }]);
  });

  it('the appointment reminder reaches the customer and the member on the job (10.2)', async () => {
    await notify.handle(event('AppointmentReminderDue', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, startsAt: '2026-12-20T03:00:00.000Z' }));
    expect(store.rows.map((r) => [r.recipientKey, r.type])).toEqual([
      [`u:${CUSTOMER}`, 'appointment_soon'],
      [`u:${OPERATOR}`, 'job_soon'],
    ]);
    expect(queued.map((q) => q.type)).toEqual(['appointment_soon', 'job_soon']);
  });

  it('a pending or confirm-payment reminder pushes the open item again, adding no line (10.2)', async () => {
    await notify.handle(event('BookingCreated', { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, type: 'standard' }));
    queued = [];
    await notify.handle(event('BookingPendingReminder', { bookingId: BOOKING, orgId: ORG, startsAt: '2026-12-20T03:00:00.000Z', confirmBy: '2026-12-20T02:00:00.000Z' }));
    expect(store.rows).toHaveLength(1);
    expect(queued.map((q) => [q.type, q.nudge])).toEqual([['booking_to_accept', true]]);

    queued = [];
    await notify.handle(event('PaymentConfirmReminderDue', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'qris', recipients: 'managers', n: 1 }));
    expect(queued).toEqual([]);
    await notify.handle(event('PaymentSubmitted', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'qris', amount: 250_000 }));
    queued = [];
    await notify.handle(event('PaymentConfirmReminderDue', { paymentId: PAYMENT, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, method: 'qris', recipients: 'managers', n: 1 }));
    expect(queued.map((q) => [q.type, q.nudge])).toEqual([['proof_to_confirm', true]]);
  });

  it('events it doesn’t know are ignored', async () => {
    await notify.handle(event('SlotHeld', { bookingId: BOOKING }));
    expect(store.rows).toEqual([]);
  });
});
