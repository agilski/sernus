import { describe, expect, it } from 'vitest';
import { plan, recipientKey, type BookingFacts, type Planned, type ReportFacts } from './notification-rules.js';

const ids = {
  booking: '01936a7e-0000-7000-8000-00000000b001',
  org: '01936a7e-0000-7000-8000-00000000c001',
  customer: '01936a7e-0000-7000-8000-00000000d001',
  operator: '01936a7e-0000-7000-8000-00000000e001',
  other: '01936a7e-0000-7000-8000-00000000e002',
  admin: '01936a7e-0000-7000-8000-00000000f001',
  payment: '01936a7e-0000-7000-8000-00000000a001',
  request: '01936a7e-0000-7000-8000-00000000a002',
  conversation: '01936a7e-0000-7000-8000-00000000a003',
};

const booking: BookingFacts = {
  bookingId: ids.booking,
  orgId: ids.org,
  customerId: ids.customer,
  referenceNo: 'SRN-2611-4821',
  serviceTitle: 'AC cleaning',
  startsAt: '2026-11-21T03:00:00.000Z',
  allDay: false,
  timeZone: 'Asia/Jakarta',
  businessName: 'AC Teknik Jaya',
  customerName: 'Tara',
};

const customer = { kind: 'user', userId: ids.customer } as const;
const managers = { kind: 'managers', orgId: ids.org } as const;
const operator = { kind: 'user', userId: ids.operator } as const;
const short = (p: Planned) => [recipientKey(p.recipient), p.type, p.kind];
const status = (from: string | null, to: string, more: Record<string, unknown> = {}) =>
  plan({ type: 'BookingStatusChanged', booking, from, to, actorKind: 'member', actorId: ids.admin, actorName: 'Dewi', cancellation: null, operatorUserId: ids.operator, operatorName: 'Agus', ...more } as never);

describe('quote requests (12.1)', () => {
  const quote = (from: string | null, to: string, more: Record<string, unknown> = {}) => status(from, to, { bookingType: 'quote', operatorUserId: null, operatorName: null, ...more });

  it('a new quote request is a Needs action item (Quotes) for the Owner and Admins until it leaves Quote requested', () => {
    const p = plan({ type: 'BookingCreated', booking, bookingType: 'quote' });
    expect(p.add.map(short)).toEqual([[`m:${ids.org}`, 'quote_to_send', 'action']]);
    expect(p.add[0]).toMatchObject({ category: 'quote', tone: 'action', key: `accept:${ids.booking}`, link: { type: 'booking', id: ids.booking } });
    expect(quote('quote_requested', 'quote_sent').resolve).toEqual([{ key: `accept:${ids.booking}` }]);
    expect(quote('quote_requested', 'cancelled', { cancellation: 'declined' }).resolve).toEqual([{ key: `accept:${ids.booking}` }]);
  });

  it('declined and expired reach the customer; a withdrawn request reaches the Owner and Admins', () => {
    expect(quote('quote_requested', 'cancelled', { cancellation: 'declined' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'quote_request_declined', 'update']]);
    expect(quote('quote_requested', 'cancelled', { actorKind: 'system', actorId: null, cancellation: 'auto_cancelled' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'quote_request_expired', 'update']]);
    const withdrawn = quote('quote_sent', 'cancelled', { actorKind: 'customer', actorId: ids.customer, cancellation: 'by_customer' });
    expect(withdrawn.add.map(short)).toEqual([[`m:${ids.org}`, 'quote_request_withdrawn', 'update']]);
    expect(withdrawn.add[0]).toMatchObject({ category: 'quote', tone: 'problem', actorUserId: ids.customer });
  });

  it('an edited brief is a line for the Owner and Admins, saying when the dates changed', () => {
    const p = plan({ type: 'QuoteBriefEdited', booking, datesChanged: true });
    expect(p.add.map(short)).toEqual([[`m:${ids.org}`, 'quote_brief_edited', 'update']]);
    expect(p.add[0]).toMatchObject({ category: 'quote', tone: 'info', actorUserId: ids.customer, facts: { datesChanged: true } });
  });
});

describe('quotes (12.2)', () => {
  const quote = (from: string | null, to: string, more: Record<string, unknown> = {}) => status(from, to, { bookingType: 'quote', operatorUserId: null, operatorName: null, ...more });
  const sent = (revision: number) => plan({ type: 'QuoteSent', booking, revision, total: 1_500_000, expiresAt: '2026-12-22T10:00:00.000Z' } as never);

  it('a sent quote reaches the customer with its total and expiry; a revision has its own words', () => {
    expect(sent(1).add.map(short)).toEqual([[`u:${ids.customer}`, 'quote_received', 'update']]);
    expect(sent(1).add[0]).toMatchObject({ category: 'quote', tone: 'action', link: { type: 'booking', id: ids.booking }, facts: { amount: 1_500_000, until: '2026-12-22T10:00:00.000Z' } });
    expect(sent(2).add.map(short)).toEqual([[`u:${ids.customer}`, 'quote_revised', 'update']]);
    expect(sent(2).resolve).toEqual([]);
  });

  it('an expired quote reaches the customer and the Owner and Admins', () => {
    const p = quote('quote_sent', 'expired', { actorKind: 'system', actorId: null });
    expect(p.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'quote_expired', 'update'],
      [`m:${ids.org}`, 'team_quote_expired', 'update'],
    ]);
    expect(p.add.every((l) => l.category === 'quote' && l.tone === 'problem')).toBe(true);
  });
});

describe('accept and deposit (12.3)', () => {
  const quote = (from: string | null, to: string, more: Record<string, unknown> = {}) => status(from, to, { bookingType: 'quote', operatorUserId: null, operatorName: null, ...more });
  const byCustomer = { actorKind: 'customer', actorId: ids.customer, actorName: 'Tara' };

  it('an accepted quote reaches the Owner and Admins, saying whether a deposit is due', () => {
    const booked = quote('quote_sent', 'booked', byCustomer);
    expect(booked.add.map(short)).toEqual([[`m:${ids.org}`, 'quote_accepted', 'update']]);
    expect(booked.add[0]).toMatchObject({ category: 'quote', tone: 'done', actorUserId: ids.customer, facts: { deposit: false } });
    expect(quote('quote_sent', 'deposit_due', byCustomer).add.map((l) => [l.type, l.facts.deposit])).toEqual([['quote_accepted', true]]);
  });

  it('a confirmed deposit (Deposit due → Booked) adds nothing: the payment lines say it', () => {
    expect(quote('deposit_due', 'booked').add).toEqual([]);
  });

  it('a deposit not paid in time reaches both sides in its own words', () => {
    const p = quote('deposit_due', 'cancelled', { actorKind: 'system', actorId: null, actorName: null, cancellation: 'auto_cancelled' });
    expect(p.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'deposit_expired', 'update'],
      [`m:${ids.org}`, 'team_deposit_expired', 'update'],
    ]);
    expect(p.add.every((l) => l.category === 'booking' && l.tone === 'problem')).toBe(true);
  });

  it('cancelled while the deposit is due: the other side is told, as for any booking', () => {
    expect(quote('deposit_due', 'cancelled', { ...byCustomer, cancellation: 'by_customer' }).add.map(short)).toEqual([[`m:${ids.org}`, 'booking_cancelled_by_customer', 'update']]);
    expect(quote('deposit_due', 'cancelled', { cancellation: 'by_provider' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_cancelled_by_provider', 'update']]);
  });

  it('a deposit reminder reaches the customer with the amount and the deadline', () => {
    const p = plan({ type: 'DepositReminderDue', booking, amount: 900_000, dueBy: '2026-12-22T10:00:00.000Z' } as never);
    expect(p.add.map(short)).toEqual([[`u:${ids.customer}`, 'deposit_reminder', 'update']]);
    expect(p.add[0]).toMatchObject({ category: 'payment', tone: 'action', facts: { amount: 900_000, until: '2026-12-22T10:00:00.000Z' } });
  });

  it('a confirmed deposit payment says it is the deposit on both lines', () => {
    const p = plan({ type: 'PaymentConfirmed', booking, paymentId: ids.payment, amount: 900_000, deposit: true } as never);
    expect(p.add.map((l) => [l.type, l.facts.deposit])).toEqual([['payment_confirmed', true], ['payment_received', true]]);
  });
});

describe('person in charge (12.4)', () => {
  const pic = (picUserId: string, previousUserId: string | null) => plan({ type: 'PicAssigned', booking, picUserId, picName: 'Agus', previousUserId, byUserId: ids.admin });

  it('the first PIC: their Needs action item, the customer gets the name, the Owner and Admins an update (not whoever did it); the missing-PIC item resolves', () => {
    const p = pic(ids.operator, null);
    expect(p.add.map(short)).toEqual([
      [`u:${ids.operator}`, 'pic_new', 'action'],
      [`u:${ids.customer}`, 'pic_assigned', 'update'],
      [`m:${ids.org}`, 'team_pic_assigned', 'update'],
    ]);
    expect(p.add[0]).toMatchObject({ key: `newjob:${ids.booking}:${ids.operator}`, category: 'job' });
    expect(p.add[1]).toMatchObject({ category: 'booking', tone: 'info', facts: { name: 'Agus' } });
    expect(p.add[2]).toMatchObject({ category: 'job', actorUserId: ids.admin, facts: { name: 'Agus' } });
    expect(p.resolve).toEqual([{ key: `pic:${ids.booking}` }]);
  });

  it('a change: the new PIC’s item, the customer told it changed, the old PIC told they are no longer in charge (their item resolves)', () => {
    const p = pic(ids.other, ids.operator);
    expect(p.add.map(short)).toEqual([
      [`u:${ids.other}`, 'pic_new', 'action'],
      [`u:${ids.customer}`, 'pic_changed', 'update'],
      [`m:${ids.org}`, 'team_pic_changed', 'update'],
      [`u:${ids.operator}`, 'pic_removed', 'update'],
    ]);
    expect(p.resolve).toEqual([{ key: `pic:${ids.booking}` }, { key: `newjob:${ids.booking}:${ids.operator}` }]);
  });

  it('no PIC near the start (QT-13): one Needs action item for the Owner and Admins; the second reminder pushes it again', () => {
    const p = plan({ type: 'PicReminderDue', booking });
    expect(p.add.map(short)).toEqual([[`m:${ids.org}`, 'pic_missing', 'action']]);
    expect(p.add[0]).toMatchObject({ key: `pic:${ids.booking}`, category: 'job' });
    expect(p.nudge).toEqual([{ key: `pic:${ids.booking}` }]);
  });
});

describe('balance and refunds (12.5)', () => {
  const cancelled = (amount: number, askedBy = 'customer') =>
    status('booked', 'cancelled', { bookingType: 'quote', cancellation: 'by_provider', refund: { amount, askedBy } });

  it('cancelled after the deposit: the customer is told the refund (or none); the PIC loses the job; the other managers see it in Updates', () => {
    const p = cancelled(150_000);
    expect(p.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'booking_cancelled_refund', 'update'],
      [`u:${ids.operator}`, 'job_cancelled', 'update'],
      [`m:${ids.org}`, 'team_booking_cancelled', 'update'],
    ]);
    expect(p.add[0]).toMatchObject({ tone: 'problem', category: 'booking', facts: { amount: 150_000 } });
    expect(p.add[2]).toMatchObject({ actorUserId: ids.admin, facts: { amount: 150_000 } });
    expect(cancelled(0).add.map(short)[0]).toEqual([`u:${ids.customer}`, 'booking_cancelled_no_refund', 'update']);
  });

  it('a refund due is a Needs action item for the Owner and Admins until the proof is in; reminders push it again', () => {
    const due = plan({ type: 'RefundDue', booking, amount: 150_000, dueBy: '2026-12-25T03:00:00.000Z' });
    expect(due.add.map(short)).toEqual([[`m:${ids.org}`, 'refund_due', 'action']]);
    expect(due.add[0]).toMatchObject({ key: `refund:${ids.booking}`, category: 'payment', facts: { amount: 150_000, until: '2026-12-25T03:00:00.000Z' } });
    expect(plan({ type: 'RefundReminderDue', booking })).toEqual({ add: [], resolve: [], nudge: [{ key: `refund:${ids.booking}` }] });
  });

  it('the refund proof: the customer is told; the item is done', () => {
    const p = plan({ type: 'RefundRecorded', booking, amount: 150_000, byUserId: ids.admin });
    expect(p.add.map(short)).toEqual([[`u:${ids.customer}`, 'refund_sent', 'update']]);
    expect(p.add[0]).toMatchObject({ tone: 'done', category: 'payment', facts: { amount: 150_000 } });
    expect(p.resolve).toEqual([{ key: `refund:${ids.booking}` }]);
  });

  it('the invoice tells the customer the balance; with nothing left to pay there is no invoice line', () => {
    expect(plan({ type: 'InvoiceIssued', booking, total: 500_000, balance: 350_000 }).add[0]).toMatchObject({ type: 'invoice_ready', facts: { amount: 350_000 } });
    expect(plan({ type: 'InvoiceIssued', booking, total: 150_000, balance: 0 }).add).toEqual([]);
  });
});

describe('reports (13.1)', () => {
  const reportId = '01936a7e-0000-7000-8000-00000000a009';
  const fromCustomer: ReportFacts = { reportId, reference: 'RPT-2701-0001', reporterId: ids.customer, reporterSide: 'customer', orgId: ids.org, customerId: null, businessName: 'AC Teknik Jaya' };
  const fromOperator: ReportFacts = { reportId, reference: 'RPT-2701-0002', reporterId: ids.operator, reporterSide: 'provider', orgId: ids.org, customerId: ids.customer, businessName: 'AC Teknik Jaya' };
  const fromHelp: ReportFacts = { ...fromCustomer, orgId: null, businessName: null };

  it('Sernus writes to the reporter: a reply on their report', () => {
    const p = plan({ type: 'ReportMessageSent', report: fromCustomer, thread: 'reporter', firstAsk: false });
    expect(p.add.map(short)).toEqual([[`u:${ids.customer}`, 'report_reply', 'update']]);
    expect(p.add[0]).toMatchObject({ category: 'report', link: { type: 'report', id: reportId }, facts: { report: 'RPT-2701-0001' }, orgId: ids.org });
  });

  it('a Help report with no business still has a line (its own id stands in for the business)', () => {
    const p = plan({ type: 'ReportMessageSent', report: fromHelp, thread: 'reporter', firstAsk: false });
    expect(p.add[0]).toMatchObject({ recipient: customer, orgId: reportId });
  });

  it('first asked to act: a Needs action item for the Owner and Admins, or a line for the customer', () => {
    const asked = plan({ type: 'ReportMessageSent', report: fromCustomer, thread: 'counterpart', firstAsk: true });
    expect(asked.add.map(short)).toEqual([[`m:${ids.org}`, 'report_action', 'action']]);
    expect(asked.add[0]).toMatchObject({ key: `report:${reportId}`, tone: 'action' });
    const customerAsked = plan({ type: 'ReportMessageSent', report: fromOperator, thread: 'counterpart', firstAsk: true });
    expect(customerAsked.add.map(short)).toEqual([[`u:${ids.customer}`, 'report_action', 'update']]);
    expect(plan({ type: 'ReportMessageSent', report: fromCustomer, thread: 'counterpart', firstAsk: false }).add.map(short)).toEqual([[`m:${ids.org}`, 'report_reply', 'update']]);
  });

  it('resolved: the reporter always; the other side only if asked; their item closes', () => {
    expect(plan({ type: 'ReportResolved', report: fromCustomer, counterpartAsked: false }).add.map(short)).toEqual([[`u:${ids.customer}`, 'report_resolved', 'update']]);
    const both = plan({ type: 'ReportResolved', report: fromOperator, counterpartAsked: true });
    expect(both.add.map(short)).toEqual([[`u:${ids.operator}`, 'report_resolved', 'update'], [`u:${ids.customer}`, 'report_resolved', 'update']]);
    expect(both.resolve).toEqual([{ key: `report:${reportId}` }]);
  });

  it('a refund request: Needs action until the proof is in, reminded, and the customer told who paid', () => {
    const asked = plan({ type: 'RefundRequested', booking, reportId, refundRequestId: ids.request, amount: 50_000, payBy: '2027-01-07' });
    expect(asked.add.map(short)).toEqual([[`m:${ids.org}`, 'refund_requested', 'action']]);
    expect(asked.add[0]).toMatchObject({ key: `refund-request:${ids.request}`, category: 'report', link: { type: 'report', id: reportId }, facts: { amount: 50_000, day: '2027-01-07' } });
    expect(plan({ type: 'RefundRequestReminderDue', refundRequestId: ids.request })).toEqual({ add: [], resolve: [], nudge: [{ key: `refund-request:${ids.request}` }] });
    const paid = plan({ type: 'RefundRequestPaid', booking, reportId, refundRequestId: ids.request, amount: 50_000, byProvider: false });
    expect(paid.add.map(short)).toEqual([[`u:${ids.customer}`, 'report_refund_sent', 'update']]);
    expect(paid.add[0]).toMatchObject({ facts: { byProvider: false }, link: { type: 'report', id: reportId } });
    expect(paid.resolve).toEqual([{ key: `refund-request:${ids.request}` }]);
  });

  it('asked to pay by transfer; marking received says nothing here (the payment confirmation does)', () => {
    expect(plan({ type: 'ReportPaymentAction', booking, action: 'ask_to_pay' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'pay_by_transfer', 'update']]);
    expect(plan({ type: 'ReportPaymentAction', booking, action: 'mark_received' }).add).toEqual([]);
  });

  it('a reopened invoice: the customer told, the Owner and Admins asked to fix it until it is sent again', () => {
    const p = plan({ type: 'InvoiceReopened', booking });
    expect(p.add.map(short)).toEqual([[`u:${ids.customer}`, 'invoice_reopened', 'update'], [`m:${ids.org}`, 'invoice_to_fix', 'action']]);
    expect(p.add[1]).toMatchObject({ key: `invoice-fix:${ids.booking}` });
    expect(plan({ type: 'InvoiceIssued', booking, total: 1000, balance: 1000 }).resolve).toEqual([{ key: `invoice-fix:${ids.booking}` }]);
    expect(plan({ type: 'InvoiceIssued', booking, total: 1000, balance: 0 }).resolve).toEqual([{ key: `invoice-fix:${ids.booking}` }]);
  });
});

describe('who gets what (roadmap 10.1)', () => {
  it('a new standard booking is a Needs action item for the Owner and Admins until it leaves Pending', () => {
    const p = plan({ type: 'BookingCreated', booking, bookingType: 'standard' });
    expect(p.add.map(short)).toEqual([[`m:${ids.org}`, 'booking_to_accept', 'action']]);
    expect(p.add[0]).toMatchObject({ recipient: managers, category: 'booking', tone: 'action', key: `accept:${ids.booking}`, link: { type: 'booking', id: ids.booking } });
    expect(p.add[0]!.facts).toMatchObject({ customer: 'Tara', service: 'AC cleaning', when: booking.startsAt, timeZone: 'Asia/Jakarta' });
    expect(status('pending', 'booked').resolve).toEqual([{ key: `accept:${ids.booking}` }]);
    expect(status('pending', 'cancelled', { cancellation: 'declined' }).resolve).toContainEqual({ key: `accept:${ids.booking}` });
  });

  it('confirmed, declined, expired and cancelled by the provider reach the customer', () => {
    expect(status('pending', 'booked').add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_confirmed', 'update']]);
    expect(status('pending', 'booked').add[0]).toMatchObject({ tone: 'done', facts: { business: 'AC Teknik Jaya', ref: 'SRN-2611-4821' } });
    expect(status('pending', 'cancelled', { cancellation: 'declined' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_declined', 'update']]);
    expect(status('pending', 'cancelled', { actorKind: 'system', actorId: null, cancellation: 'auto_cancelled' }).add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_expired', 'update']]);
    const byProvider = status('booked', 'cancelled', { cancellation: 'by_provider' });
    expect(byProvider.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'booking_cancelled_by_provider', 'update'],
      [`u:${ids.operator}`, 'job_cancelled', 'update'],
    ]);
    expect(byProvider.add.every((a) => a.tone === 'problem')).toBe(true);
  });

  it('a customer cancel goes to the Owner and Admins and the operator; technician didn’t come is its own line', () => {
    const cancel = status('booked', 'cancelled', { actorKind: 'customer', actorId: ids.customer, actorName: 'Tara', cancellation: 'by_customer' });
    expect(cancel.add.map(short)).toEqual([
      [`m:${ids.org}`, 'booking_cancelled_by_customer', 'update'],
      [`u:${ids.operator}`, 'job_cancelled', 'update'],
    ]);
    const noShow = status('booked', 'cancelled', { actorKind: 'customer', actorId: ids.customer, cancellation: 'technician_didnt_come' });
    expect(noShow.add.map(short)).toEqual([
      [`m:${ids.org}`, 'technician_didnt_come', 'update'],
      [`u:${ids.operator}`, 'job_cancelled', 'update'],
    ]);
    // Customer not there: the operator did it, so only the customer hears.
    const notThere = status('on_the_way', 'cancelled', { actorId: ids.operator, actorName: 'Agus', cancellation: 'customer_not_there' });
    expect(notThere.add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_no_show', 'update']]);
  });

  it('job steps: the customer sees on the way and started; the Owner and Admins see on the way, started and finished', () => {
    const trip = status('booked', 'on_the_way', { actorId: ids.operator, actorName: 'Agus' });
    expect(trip.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'operator_on_the_way', 'update'],
      [`m:${ids.org}`, 'team_job_on_the_way', 'update'],
    ]);
    expect(trip.add[1]).toMatchObject({ actorUserId: ids.operator, facts: { operator: 'Agus' } });
    expect(trip.resolve).toContainEqual({ key: `newjob:${ids.booking}:${ids.operator}` });
    const started = status('on_the_way', 'on_progress', { actorId: ids.operator, actorName: 'Agus' });
    expect(started.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'job_started', 'update'],
      [`m:${ids.org}`, 'team_job_started', 'update'],
      [`u:${ids.operator}`, 'photos_needed', 'action'],
    ]);
    expect(started.resolve).toEqual([{ key: `late:${ids.booking}` }]);
    const finished = status('on_progress', 'finished', { actorId: ids.operator, actorName: 'Agus' });
    expect(finished.add.map(short)).toEqual([[`m:${ids.org}`, 'team_job_finished', 'update']]);
    expect(finished.resolve).toEqual([{ key: `photos:${ids.booking}` }]);
    expect(status('finished', 'completed').add.map(short)).toEqual([[`u:${ids.customer}`, 'review_request', 'update']]);
  });

  it('a new job is the operator’s Needs action item; a reassign moves it and tells the one who lost it', () => {
    const first = plan({ type: 'OperatorAssigned', booking, operatorUserId: ids.operator, previousUserId: null });
    expect(first.add.map(short)).toEqual([[`u:${ids.operator}`, 'new_job', 'action']]);
    expect(first.add[0]).toMatchObject({ key: `newjob:${ids.booking}:${ids.operator}`, category: 'job' });
    const moved = plan({ type: 'OperatorAssigned', booking, operatorUserId: ids.other, previousUserId: ids.operator });
    expect(moved.add.map(short)).toEqual([
      [`u:${ids.other}`, 'new_job', 'action'],
      [`u:${ids.operator}`, 'job_unassigned', 'update'],
    ]);
    expect(moved.resolve).toEqual([{ key: `newjob:${ids.booking}:${ids.operator}` }]);
  });

  it('work photos needed resolves with the first photo', () => {
    expect(plan({ type: 'JobEvidenceAdded', booking }).resolve).toEqual([{ key: `photos:${ids.booking}` }]);
  });

  it('reschedule: the request is Needs action; the answer reaches the customer and the operator', () => {
    const asked = plan({ type: 'RescheduleRequested', booking, requestId: ids.request, startsAt: '2026-11-22T03:00:00.000Z', allDay: false });
    expect(asked.add.map(short)).toEqual([[`m:${ids.org}`, 'reschedule_to_answer', 'action']]);
    expect(asked.add[0]).toMatchObject({ key: `reschedule:${ids.request}`, facts: { when: '2026-11-22T03:00:00.000Z' } });
    const closed = (outcome: string) => plan({ type: 'RescheduleRequestClosed', booking, requestId: ids.request, outcome } as never);
    expect(closed('declined').add.map(short)).toEqual([[`u:${ids.customer}`, 'reschedule_declined', 'update']]);
    expect(closed('expired').add.map(short)).toEqual([[`u:${ids.customer}`, 'reschedule_expired', 'update']]);
    expect(closed('withdrawn').add).toEqual([]);
    expect(closed('accepted').add).toEqual([]);
    expect(closed('withdrawn').resolve).toEqual([{ key: `reschedule:${ids.request}` }]);
    const accepted = plan({ type: 'BookingRescheduled', booking, requestId: ids.request, startsAt: '2026-11-22T03:00:00.000Z', allDay: false, status: 'booked', operatorUserId: ids.operator });
    expect(accepted.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'reschedule_accepted', 'update'],
      [`u:${ids.operator}`, 'job_rescheduled', 'update'],
    ]);
    expect(plan({ type: 'BookingRescheduled', booking, requestId: null, startsAt: booking.startsAt, allDay: false, status: 'pending', operatorUserId: null }).add).toEqual([]);
  });

  it('running late is Needs action for the Owner and Admins until the job starts', () => {
    const late = plan({ type: 'TripRunningLate', booking, operatorName: 'Agus' });
    expect(late.add.map(short)).toEqual([[`m:${ids.org}`, 'running_late', 'action']]);
    expect(late.add[0]).toMatchObject({ key: `late:${ids.booking}`, category: 'job', tone: 'action' });
    expect(status('on_the_way', 'cancelled', { cancellation: 'customer_not_there', actorId: ids.operator }).resolve).toContainEqual({ key: `late:${ids.booking}` });
  });

  it('payments: invoice and reminders to the customer; a proof to the Owner and Admins, cash to the operator', () => {
    expect(plan({ type: 'InvoiceIssued', booking, total: 250_000, balance: 250_000 }).add.map(short)).toEqual([[`u:${ids.customer}`, 'invoice_ready', 'update']]);
    const reminder = plan({ type: 'PaymentReminderDue', booking, n: 2, total: 250_000 });
    expect(reminder.add[0]).toMatchObject({ recipient: customer, type: 'payment_reminder', category: 'payment', tone: 'action', facts: { n: 2, amount: 250_000 } });
    const proof = plan({ type: 'PaymentSubmitted', booking, paymentId: ids.payment, method: 'bank_transfer', amount: 250_000, operatorUserId: ids.operator });
    expect(proof.add.map(short)).toEqual([[`m:${ids.org}`, 'proof_to_confirm', 'action']]);
    expect(proof.add[0]!.key).toBe(`payment:${ids.payment}`);
    const cash = plan({ type: 'PaymentSubmitted', booking, paymentId: ids.payment, method: 'cash', amount: 250_000, operatorUserId: ids.operator });
    expect(cash.add.map(short)).toEqual([[`u:${ids.operator}`, 'cash_to_confirm', 'action']]);
    expect(plan({ type: 'PaymentSubmitted', booking, paymentId: ids.payment, method: 'cash', amount: 1, operatorUserId: null }).add).toEqual([]);

    const confirmed = plan({ type: 'PaymentConfirmed', booking, paymentId: ids.payment, amount: 250_000, deposit: false });
    expect(confirmed.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'payment_confirmed', 'update'],
      [`m:${ids.org}`, 'payment_received', 'update'],
    ]);
    expect(confirmed.resolve).toEqual([{ key: `payment:${ids.payment}` }]);
    const rejected = plan({ type: 'PaymentRejected', booking, paymentId: ids.payment, reason: 'amount_mismatch' });
    expect(rejected.add[0]).toMatchObject({ recipient: customer, type: 'payment_rejected', tone: 'problem', facts: { reason: 'amount_mismatch' } });
    expect(rejected.resolve).toEqual([{ key: `payment:${ids.payment}` }]);
    expect(plan({ type: 'CashNotReceived', booking, paymentId: ids.payment })).toEqual({ add: [], resolve: [{ key: `payment:${ids.payment}` }] });
  });

  it('chat: one refreshed line per conversation on the other side', () => {
    const fromCustomer = plan({ type: 'MessageSent', conversationId: ids.conversation, orgId: ids.org, customerId: ids.customer, senderId: ids.customer, senderRole: 'customer', businessName: 'AC Teknik Jaya', customerName: 'Tara' });
    expect(fromCustomer.add.map(short)).toEqual([[`m:${ids.org}`, 'chat_message', 'update']]);
    expect(fromCustomer.add[0]).toMatchObject({ key: `chat:${ids.conversation}`, collapse: true, link: { type: 'conversation', id: ids.conversation }, facts: { from: 'Tara' } });
    const fromTeam = plan({ type: 'MessageSent', conversationId: ids.conversation, orgId: ids.org, customerId: ids.customer, senderId: ids.admin, senderRole: 'admin', businessName: 'AC Teknik Jaya', customerName: 'Tara' });
    expect(fromTeam.add.map(short)).toEqual([[`u:${ids.customer}`, 'chat_message', 'update']]);
    expect(fromTeam.add[0]).toMatchObject({ actorUserId: ids.admin, facts: { from: 'AC Teknik Jaya' } });
  });

  it('team: a join reaches the Owner and Admins; days off are Needs action, and the answer reaches the member', () => {
    const joined = plan({ type: 'MemberJoined', orgId: ids.org, userId: ids.operator, role: 'operator', name: 'Agus' });
    expect(joined.add.map(short)).toEqual([[`m:${ids.org}`, 'member_joined', 'update']]);
    expect(joined.add[0]).toMatchObject({ actorUserId: ids.operator, link: { type: 'team', id: ids.org }, facts: { name: 'Agus', role: 'operator' } });
    expect(plan({ type: 'MemberJoined', orgId: ids.org, userId: ids.operator, role: 'owner', name: 'Budi' }).add).toEqual([]);

    const asked = plan({ type: 'DayOffRequested', orgId: ids.org, requestId: ids.request, memberUserId: ids.operator, memberName: 'Agus', dates: ['2026-12-20', '2026-12-21'] });
    expect(asked.add.map(short)).toEqual([[`m:${ids.org}`, 'day_off_to_answer', 'action']]);
    expect(asked.add[0]).toMatchObject({ key: `dayoff:${ids.request}`, category: 'team', actorUserId: ids.operator, link: { type: 'day_off_request', id: ids.request } });
    const answer = (type: 'DaysOffSet' | 'DayOffDeclined' | 'DaysOffCancelled', by: string) =>
      plan({ type, orgId: ids.org, requestId: ids.request, memberUserId: ids.operator, byUserId: by, dates: ['2026-12-20'] });
    expect(answer('DaysOffSet', ids.admin).add.map(short)).toEqual([[`u:${ids.operator}`, 'days_off_approved', 'update']]);
    expect(answer('DayOffDeclined', ids.admin).add.map(short)).toEqual([[`u:${ids.operator}`, 'days_off_declined', 'update']]);
    expect(answer('DaysOffSet', ids.operator).add).toEqual([]);
    expect(answer('DaysOffCancelled', ids.operator)).toEqual({ add: [], resolve: [{ key: `dayoff:${ids.request}` }] });
  });

  it('nobody hears about their own action (except through the shared Owner and Admin list, filtered at read time)', () => {
    const byOperatorOwnJob = status('booked', 'cancelled', { actorId: ids.operator, cancellation: 'by_provider' });
    expect(byOperatorOwnJob.add.map((a) => recipientKey(a.recipient))).not.toContain(`u:${ids.operator}`);
  });

  it('2 hours before a Booked start: the customer is reminded and the member on the job gets Job starting soon (10.2)', () => {
    const p = plan({ type: 'AppointmentReminderDue', booking, operatorUserId: ids.operator });
    expect(p.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'appointment_soon', 'update'],
      [`u:${ids.operator}`, 'job_soon', 'update'],
    ]);
    expect(p.add[0]).toMatchObject({ category: 'booking', tone: 'info', facts: { business: 'AC Teknik Jaya', when: booking.startsAt } });
    expect(p.add[1]).toMatchObject({ category: 'job', tone: 'action', facts: { customer: 'Tara', when: booking.startsAt } });
    expect(plan({ type: 'AppointmentReminderDue', booking, operatorUserId: null }).add.map(short)).toEqual([[`u:${ids.customer}`, 'appointment_soon', 'update']]);
  });

  it('reminders about open work add no line: they push the open item again (10.2)', () => {
    expect(plan({ type: 'BookingPendingReminder', bookingId: ids.booking })).toEqual({ add: [], resolve: [], nudge: [{ key: `accept:${ids.booking}` }] });
    expect(plan({ type: 'PaymentConfirmReminderDue', paymentId: ids.payment })).toEqual({ add: [], resolve: [], nudge: [{ key: `payment:${ids.payment}` }] });
  });

  it('Completed asks the customer for a review: a line with no push (11.1)', () => {
    const p = status('finished', 'completed');
    expect(p.add.map(short)).toContainEqual([`u:${ids.customer}`, 'review_request', 'update']);
    expect(p.add.find((a) => a.type === 'review_request')).toMatchObject({ category: 'review', tone: 'action', link: { type: 'booking', id: ids.booking }, facts: { business: 'AC Teknik Jaya' } });
  });

  it('a new review reaches the Owner and Admins; an edit only when they already replied (11.1)', () => {
    const review = '01936a7e-0000-7000-8000-00000000a009';
    const posted = plan({ type: 'ReviewPosted', booking, reviewId: review, rating: 4 });
    expect(posted.add.map(short)).toEqual([[`m:${ids.org}`, 'new_review', 'update']]);
    expect(posted.add[0]).toMatchObject({ category: 'review', tone: 'info', link: { type: 'review', id: review }, facts: { customer: 'Tara', rating: 4, service: 'AC cleaning' }, actorUserId: ids.customer });
    expect(plan({ type: 'ReviewEdited', booking, reviewId: review, rating: 2, replied: false }).add).toEqual([]);
    const edited = plan({ type: 'ReviewEdited', booking, reviewId: review, rating: 2, replied: true });
    expect(edited.add.map(short)).toEqual([[`m:${ids.org}`, 'review_edited', 'update']]);
    expect(edited.add[0]).toMatchObject({ tone: 'action', link: { type: 'review', id: review }, facts: { rating: 2 } });
  });

  it('the provider’s reply reaches the customer (11.1)', () => {
    const replied = plan({ type: 'ReviewReplied', booking, by: ids.admin });
    expect(replied.add.map(short)).toEqual([[`u:${ids.customer}`, 'review_replied', 'update']]);
    expect(replied.add[0]).toMatchObject({ category: 'review', tone: 'info', link: { type: 'booking', id: ids.booking }, facts: { business: 'AC Teknik Jaya' }, actorUserId: ids.admin });
  });

  it('Sernus’s decision on a flag reaches the customer and the Owner and Admins; the notes stay on the review (13.3)', () => {
    const review = '01936a7e-0000-7000-8000-00000000a009';
    const until = '2027-01-12T03:00:00.000Z';
    const decided = (action: 'asked' | 'hidden' | 'kept' | 'unhidden', notes = { customerNote: false, providerNote: false }) =>
      plan({ type: 'ReviewFlagDecided', booking, reviewId: review, action, reason: 'personal_details', askedUntil: action === 'asked' ? until : null, ...notes });

    const asked = decided('asked', { customerNote: true, providerNote: false });
    expect(asked.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'review_asked', 'update'],
      [`m:${ids.org}`, 'review_flag_asked', 'update'],
    ]);
    expect(asked.add[0]).toMatchObject({ category: 'review', tone: 'action', link: { type: 'booking', id: ids.booking }, facts: { business: 'AC Teknik Jaya', flagReason: 'personal_details', until, timeZone: 'Asia/Jakarta', hasNote: true } });
    expect(asked.add[1]).toMatchObject({ category: 'review', tone: 'info', link: { type: 'review', id: review }, facts: { customer: 'Tara', until, hasNote: false } });

    expect(decided('hidden').add.map((p) => [p.type, p.tone])).toEqual([
      ['review_hidden', 'problem'],
      ['review_flag_hidden', 'done'],
    ]);
    expect(decided('kept').add.map((p) => [p.type, p.tone])).toEqual([
      ['review_kept', 'info'],
      ['review_flag_kept', 'info'],
    ]);
    expect(decided('unhidden').add.map((p) => [p.type, p.tone])).toEqual([
      ['review_unhidden', 'done'],
      ['review_flag_unhidden', 'info'],
    ]);
    expect(decided('hidden').add[0]!.facts).not.toHaveProperty('until');
  });

  it('recipient keys', () => {
    expect(recipientKey(customer)).toBe(`u:${ids.customer}`);
    expect(recipientKey(managers)).toBe(`m:${ids.org}`);
    expect(recipientKey(operator)).toBe(`u:${ids.operator}`);
  });
});

describe('admin fee statements (13.2)', () => {
  const statement = { statementId: '01936a7e-0000-7000-8000-00000000a010', orgId: ids.org, reference: 'ADM-2612-0001', round: 0 };
  const key = (round: number) => `statement:${statement.statementId}:${round}`;
  const link = { type: 'statement', id: statement.statementId };

  it('a statement with something due is a Needs action item for the Owner and Admins; a waived one is an update line', () => {
    const due = plan({ type: 'StatementIssued', statement, month: '2026-12', amountDue: 25_000, dueOn: '2027-01-15', waived: false });
    expect(due.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_to_pay', 'action']]);
    expect(due.add[0]).toMatchObject({ orgId: ids.org, category: 'payment', tone: 'action', key: key(0), link, facts: { ref: 'ADM-2612-0001', month: '2026-12', amount: 25_000, day: '2027-01-15' } });
    const waived = plan({ type: 'StatementIssued', statement, month: '2026-12', amountDue: 0, dueOn: '2027-01-15', waived: true });
    expect(waived.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_waived', 'update']]);
    expect(waived.add[0]).toMatchObject({ tone: 'info', key: null, link, facts: { ref: 'ADM-2612-0001', month: '2026-12' } });
  });

  it('reminders push the open item again; overdue and paused are problem lines', () => {
    expect(plan({ type: 'StatementReminderDue', statement })).toEqual({ add: [], resolve: [], nudge: [{ key: key(0) }] });
    const overdue = plan({ type: 'StatementOverdue', statement, dueOn: '2027-01-15' });
    expect(overdue.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_overdue', 'update']]);
    expect(overdue.add[0]).toMatchObject({ tone: 'problem', link, facts: { ref: 'ADM-2612-0001', day: '2027-01-15' } });
    expect(overdue.resolve).toEqual([]);
    const paused = plan({ type: 'StatementBookingsPaused', statement });
    expect(paused.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_bookings_paused', 'update']]);
    expect(paused.add[0]).toMatchObject({ tone: 'problem', link });
  });

  it('a proof closes the round; a rejected proof opens the next round; paid closes it with a done line', () => {
    expect(plan({ type: 'StatementProofSent', statement })).toEqual({ add: [], resolve: [{ key: key(0) }] });
    const rejected = plan({ type: 'StatementProofRejected', statement: { ...statement, round: 1 }, overdue: true });
    expect(rejected.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_proof_rejected', 'action']]);
    expect(rejected.add[0]).toMatchObject({ key: key(1), link, facts: { ref: 'ADM-2612-0001', overdue: true } });
    const paid = plan({ type: 'StatementPaid', statement: { ...statement, round: 1 }, amountDue: 25_000 });
    expect(paid.add.map(short)).toEqual([[`m:${ids.org}`, 'statement_paid', 'update']]);
    expect(paid.add[0]).toMatchObject({ tone: 'done', key: null, facts: { ref: 'ADM-2612-0001', amount: 25_000 } });
    expect(paid.resolve).toEqual([{ key: key(1) }]);
  });
});

describe('suspension (13.3)', () => {
  it('the Owner and Admins: suspended, with Sernus’s reason, then reinstated; customers and operators get nothing', () => {
    const suspended = plan({ type: 'ProviderSuspended', orgId: ids.org, reason: 'Customers paid outside Sernus' });
    expect(suspended.add.map(short)).toEqual([[`m:${ids.org}`, 'business_suspended', 'update']]);
    expect(suspended.add[0]).toMatchObject({ orgId: ids.org, tone: 'problem', category: 'booking', link: { type: 'business', id: ids.org }, facts: { reason: 'Customers paid outside Sernus' }, key: null });
    const back = plan({ type: 'ProviderReinstated', orgId: ids.org });
    expect(back.add.map(short)).toEqual([[`m:${ids.org}`, 'business_reinstated', 'update']]);
    expect(back.add[0]).toMatchObject({ tone: 'done', link: { type: 'business', id: ids.org } });
  });

  it('payment method re-review (13.3): the Owner and Admins hear Sernus approved or turned down a new method; the note stays off the line', () => {
    const approved = plan({ type: 'PaymentMethodApproved', orgId: ids.org, kind: 'qris' });
    expect(approved.add.map(short)).toEqual([[`m:${ids.org}`, 'payment_method_approved', 'update']]);
    expect(approved.add[0]).toMatchObject({ orgId: ids.org, tone: 'done', link: { type: 'payment_methods', id: ids.org }, facts: { methodKind: 'qris' }, key: null });
    const rejected = plan({ type: 'PaymentMethodRejected', orgId: ids.org, kind: 'bank', reason: 'name_mismatch', hasNote: true });
    expect(rejected.add.map(short)).toEqual([[`m:${ids.org}`, 'payment_method_rejected', 'update']]);
    expect(rejected.add[0]).toMatchObject({ tone: 'problem', link: { type: 'payment_methods', id: ids.org }, facts: { methodKind: 'bank', paymentRejectReason: 'name_mismatch', hasNote: true } });
  });

  it('"Other" suggestions (13.3): the Owner and Admins hear Sernus moved the business or didn’t add the category, with the reason code', () => {
    const merged = plan({ type: 'CategorySuggestionMerged', orgId: ids.org });
    expect(merged.add.map(short)).toEqual([[`m:${ids.org}`, 'category_suggestion_merged', 'update']]);
    expect(merged.add[0]).toMatchObject({ tone: 'done', link: { type: 'business', id: ids.org }, facts: {}, key: null });
    const declined = plan({ type: 'CategorySuggestionDeclined', orgId: ids.org, reason: 'not_offered' });
    expect(declined.add.map(short)).toEqual([[`m:${ids.org}`, 'category_suggestion_declined', 'update']]);
    expect(declined.add[0]).toMatchObject({ tone: 'problem', link: { type: 'business', id: ids.org }, facts: { suggestionDeclineReason: 'not_offered' } });
  });

  it('a booking or quote cancelled because of it: the customer is told the provider can’t take it; the accept item closes', () => {
    const p = status('pending', 'cancelled', { actorKind: 'system', actorId: null, actorName: null, cancellation: 'provider_suspended', operatorUserId: null, operatorName: null });
    expect(p.add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_provider_unavailable', 'update']]);
    expect(p.add[0]).toMatchObject({ tone: 'problem', category: 'booking' });
    expect(p.resolve).toEqual([{ key: `accept:${ids.booking}` }]);
    const quote = status('quote_sent', 'cancelled', { bookingType: 'quote', actorKind: 'system', actorId: null, actorName: null, cancellation: 'provider_suspended', operatorUserId: null, operatorName: null });
    expect(quote.add.map(short)).toEqual([[`u:${ids.customer}`, 'booking_provider_unavailable', 'update']]);
    expect(quote.add[0]).toMatchObject({ category: 'quote' });
  });
});

describe('customer warnings and bans (13.3)', () => {
  const account = { type: 'account', id: ids.customer };

  it('a warning, a ban and its lifting each reach the customer, naming the reason; Sernus’s note stays in the app', () => {
    const warned = plan({ type: 'CustomerWarned', userId: ids.customer, warningId: ids.booking, reason: 'no_shows', hasNote: true });
    expect(warned.add.map(short)).toEqual([[`u:${ids.customer}`, 'account_warned', 'update']]);
    expect(warned.add[0]).toMatchObject({ orgId: ids.customer, tone: 'problem', link: account, facts: { sanctionReason: 'no_shows', hasNote: true }, key: null });
    const banned = plan({ type: 'CustomerBanned', userId: ids.customer, reason: 'abusive_behaviour', hasNote: false });
    expect(banned.add.map(short)).toEqual([[`u:${ids.customer}`, 'account_banned', 'update']]);
    expect(banned.add[0]).toMatchObject({ tone: 'problem', link: account, facts: { sanctionReason: 'abusive_behaviour', hasNote: false } });
    const lifted = plan({ type: 'CustomerUnbanned', userId: ids.customer });
    expect(lifted.add.map(short)).toEqual([[`u:${ids.customer}`, 'account_unbanned', 'update']]);
    expect(lifted.add[0]).toMatchObject({ tone: 'done', link: account });
  });

  it('a booking cancelled because of a ban: the customer gets the usual line, the Owner and Admins are told it was a ban; the accept item closes', () => {
    const p = status('pending', 'cancelled', { actorKind: 'system', actorId: null, actorName: null, cancellation: 'customer_banned', operatorUserId: null, operatorName: null });
    expect(p.add.map(short)).toEqual([
      [`u:${ids.customer}`, 'booking_cancelled_ban', 'update'],
      [`m:${ids.org}`, 'team_booking_customer_banned', 'update'],
    ]);
    expect(p.add[1]).toMatchObject({ tone: 'info', category: 'booking' });
    expect(p.resolve).toEqual([{ key: `accept:${ids.booking}` }]);
    const quote = status('quote_requested', 'cancelled', { bookingType: 'quote', actorKind: 'system', actorId: null, actorName: null, cancellation: 'customer_banned', operatorUserId: null, operatorName: null });
    expect(quote.add.map((a) => a.category)).toEqual(['quote', 'quote']);
  });
});
