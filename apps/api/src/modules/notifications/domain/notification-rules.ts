import type { BookingStatus, NotificationCategory, NotificationKind, NotificationLink, NotificationTone, PaymentMethod, PaymentRejectReason, ProviderMemberRole, RescheduleRequestStatus } from '@sernus/contracts';

/**
 * Who gets what (roadmap 10.1): each domain event becomes lines to add and Needs action items to
 * resolve. Plain functions, no lookups: the application gathers the facts (names, the operator's
 * account) first. Text is never stored: `facts` are worded in the reader's language when read.
 */

/** One person, or the Owner and Admins of a business as one shared list (resolved for everyone). */
export type Recipient = { kind: 'user'; userId: string } | { kind: 'managers'; orgId: string };

export const recipientKey = (r: Recipient): string => (r.kind === 'user' ? `u:${r.userId}` : `m:${r.orgId}`);

export type NotificationType =
  // Customer
  | 'booking_confirmed'
  | 'appointment_soon'
  | 'booking_declined'
  | 'booking_expired'
  | 'booking_cancelled_by_provider'
  | 'booking_no_show'
  | 'operator_on_the_way'
  | 'job_started'
  | 'reschedule_accepted'
  | 'reschedule_declined'
  | 'reschedule_expired'
  | 'invoice_ready'
  | 'payment_reminder'
  | 'payment_rejected'
  | 'payment_confirmed'
  | 'review_request'
  | 'review_replied'
  | 'quote_request_declined'
  | 'quote_request_expired'
  | 'quote_received'
  | 'quote_revised'
  | 'quote_expired'
  | 'deposit_reminder'
  | 'deposit_expired'
  | 'pic_assigned'
  | 'pic_changed'
  | 'booking_cancelled_refund'
  | 'booking_cancelled_no_refund'
  | 'refund_sent'
  | 'report_refund_sent'
  | 'pay_by_transfer'
  | 'invoice_reopened'
  | 'booking_provider_unavailable'
  // Reports, either side (13.1)
  | 'report_reply'
  | 'report_action'
  | 'report_resolved'
  // Owner and Admins
  | 'booking_to_accept'
  | 'reschedule_to_answer'
  | 'proof_to_confirm'
  | 'running_late'
  | 'day_off_to_answer'
  | 'booking_cancelled_by_customer'
  | 'technician_didnt_come'
  | 'team_job_on_the_way'
  | 'team_job_started'
  | 'team_job_finished'
  | 'payment_received'
  | 'member_joined'
  | 'new_review'
  | 'review_edited'
  | 'review_asked'
  | 'review_hidden'
  | 'review_kept'
  | 'review_unhidden'
  // Warnings and bans (13.3)
  | 'account_warned'
  | 'account_banned'
  | 'account_unbanned'
  | 'booking_cancelled_ban'
  | 'review_flag_asked'
  | 'review_flag_hidden'
  | 'review_flag_kept'
  | 'review_flag_unhidden'
  | 'quote_to_send'
  | 'quote_request_withdrawn'
  | 'quote_brief_edited'
  | 'team_quote_expired'
  | 'quote_accepted'
  | 'team_deposit_expired'
  | 'team_pic_assigned'
  | 'team_pic_changed'
  | 'pic_missing'
  | 'team_booking_cancelled'
  | 'refund_due'
  | 'refund_requested'
  | 'invoice_to_fix'
  | 'team_booking_customer_banned'
  // Suspension (13.3)
  | 'business_suspended'
  | 'business_reinstated'
  // Payment method re-review (13.3)
  | 'payment_method_approved'
  | 'payment_method_rejected'
  // "Other" suggestions (13.3)
  | 'category_suggestion_merged'
  | 'category_suggestion_declined'
  // Admin fee statements (13.2)
  | 'statement_to_pay'
  | 'statement_waived'
  | 'statement_overdue'
  | 'statement_bookings_paused'
  | 'statement_proof_rejected'
  | 'statement_paid'
  // Operator (the member on the job)
  | 'new_job'
  | 'job_soon'
  | 'photos_needed'
  | 'cash_to_confirm'
  | 'job_unassigned'
  | 'pic_new'
  | 'pic_removed'
  | 'job_cancelled'
  | 'job_rescheduled'
  | 'days_off_approved'
  | 'days_off_declined'
  // Both sides
  | 'chat_message';

export type Facts = Record<string, string | number | boolean | null | readonly string[]>;

export interface Planned {
  recipient: Recipient;
  /** The business the line is about. A member's own lines show only while they read as part of it. */
  orgId: string;
  kind: NotificationKind;
  type: NotificationType;
  category: NotificationCategory;
  tone: NotificationTone;
  link: NotificationLink;
  facts: Facts;
  /** Needs action: the work it stands for (resolved by key). Chat: the one line per conversation. */
  key: string | null;
  /** Refresh the open line with this key instead of adding one (chat). */
  collapse?: boolean;
  /** Who caused it: the shared Owner and Admin list hides it from them. */
  actorUserId?: string | null;
}

export interface Resolution {
  key: string;
}

export interface Plan {
  add: Planned[];
  resolve: Resolution[];
  /** Reminders about work still open (10.2): push the open items with these keys again, no new line. */
  nudge?: Resolution[];
}

/** What every booking line may mention, looked up when the event is handled. */
export interface BookingFacts {
  bookingId: string;
  orgId: string;
  customerId: string;
  referenceNo: string;
  serviceTitle: string;
  startsAt: string;
  allDay: boolean;
  timeZone: string;
  businessName: string | null;
  customerName: string | null;
}

/** What every report line may mention (13.1). Sernus's own words stay on the report, never in a line. */
export interface ReportFacts {
  reportId: string;
  reference: string;
  reporterId: string;
  reporterSide: 'customer' | 'provider';
  /** The business; null from Help. */
  orgId: string | null;
  /** The customer of a provider's report; null on a customer's. */
  customerId: string | null;
  businessName: string | null;
}

type Cancellation = 'declined' | 'by_customer' | 'by_provider' | 'auto_cancelled' | 'customer_not_there' | 'technician_didnt_come' | 'provider_suspended' | 'customer_banned';

export type NotifyInput =
  | { type: 'BookingCreated'; booking: BookingFacts; bookingType: 'standard' | 'quote' }
  | {
      type: 'BookingStatusChanged';
      booking: BookingFacts;
      /** Standard when left out. */
      bookingType?: 'standard' | 'quote';
      from: BookingStatus | null;
      to: BookingStatus;
      actorKind: 'customer' | 'member' | 'system';
      actorId: string | null;
      actorName: string | null;
      cancellation: Cancellation | null;
      /** The member on the job (active, or the one that ended with the booking), as an account. */
      operatorUserId: string | null;
      operatorName: string | null;
      /** A quote cancelled after its deposit (12.5): what goes back. */
      refund?: { amount: number } | null;
    }
  | { type: 'QuoteBriefEdited'; booking: BookingFacts; datesChanged: boolean }
  | { type: 'QuoteSent'; booking: BookingFacts; revision: number; total: number; expiresAt: string }
  | { type: 'OperatorAssigned'; booking: BookingFacts; operatorUserId: string; previousUserId: string | null }
  | { type: 'PicAssigned'; booking: BookingFacts; picUserId: string; picName: string | null; previousUserId: string | null; byUserId: string }
  | { type: 'PicReminderDue'; booking: BookingFacts }
  | { type: 'JobEvidenceAdded'; booking: BookingFacts }
  | { type: 'RescheduleRequested'; booking: BookingFacts; requestId: string; startsAt: string; allDay: boolean }
  | { type: 'RescheduleRequestClosed'; booking: BookingFacts; requestId: string; outcome: Exclude<RescheduleRequestStatus, 'pending'> }
  | { type: 'BookingRescheduled'; booking: BookingFacts; requestId: string | null; startsAt: string; allDay: boolean; status: BookingStatus; operatorUserId: string | null }
  | { type: 'TripRunningLate'; booking: BookingFacts; operatorName: string | null }
  | { type: 'InvoiceIssued'; booking: BookingFacts; total: number; balance: number }
  | { type: 'RefundDue'; booking: BookingFacts; amount: number; dueBy: string }
  | { type: 'RefundReminderDue'; booking: BookingFacts }
  | { type: 'RefundRecorded'; booking: BookingFacts; amount: number; byUserId: string }
  | { type: 'PaymentReminderDue'; booking: BookingFacts; n: number; total: number }
  | { type: 'PaymentSubmitted'; booking: BookingFacts; paymentId: string; method: PaymentMethod; amount: number; operatorUserId: string | null }
  | { type: 'PaymentConfirmed'; booking: BookingFacts; paymentId: string; amount: number; deposit: boolean }
  | { type: 'DepositReminderDue'; booking: BookingFacts; amount: number; dueBy: string }
  | { type: 'PaymentRejected'; booking: BookingFacts; paymentId: string; reason: PaymentRejectReason }
  | { type: 'CashNotReceived'; booking: BookingFacts; paymentId: string }
  | { type: 'ReportMessageSent'; report: ReportFacts; thread: 'reporter' | 'counterpart'; firstAsk: boolean }
  | { type: 'ReportResolved'; report: ReportFacts; counterpartAsked: boolean }
  | { type: 'RefundRequested'; booking: BookingFacts; reportId: string; refundRequestId: string; amount: number; payBy: string }
  | { type: 'RefundRequestReminderDue'; refundRequestId: string }
  | { type: 'RefundRequestPaid'; booking: BookingFacts; reportId: string; refundRequestId: string; amount: number; byProvider: boolean }
  | { type: 'ReportPaymentAction'; booking: BookingFacts; action: 'ask_to_pay' | 'mark_received' }
  | { type: 'InvoiceReopened'; booking: BookingFacts }
  | {
      type: 'MessageSent';
      conversationId: string;
      orgId: string;
      customerId: string;
      senderId: string;
      senderRole: 'customer' | ProviderMemberRole;
      businessName: string | null;
      customerName: string | null;
    }
  | { type: 'AppointmentReminderDue'; booking: BookingFacts; operatorUserId: string | null }
  | { type: 'ReviewPosted'; booking: BookingFacts; reviewId: string; rating: number }
  | { type: 'ReviewEdited'; booking: BookingFacts; reviewId: string; rating: number; replied: boolean }
  | { type: 'ReviewReplied'; booking: BookingFacts; by: string }
  | {
      type: 'ReviewFlagDecided';
      booking: BookingFacts;
      reviewId: string;
      action: 'asked' | 'hidden' | 'kept' | 'unhidden';
      reason: string;
      askedUntil: string | null;
      /** Whether Sernus left each side a note (shown on the review, never in a line). */
      customerNote: boolean;
      providerNote: boolean;
    }
  | { type: 'BookingPendingReminder'; bookingId: string }
  | { type: 'PaymentConfirmReminderDue'; paymentId: string }
  | { type: 'MemberJoined'; orgId: string; userId: string; role: ProviderMemberRole; name: string | null }
  | { type: 'DayOffRequested'; orgId: string; requestId: string; memberUserId: string | null; memberName: string | null; dates: readonly string[] }
  | { type: 'DaysOffSet' | 'DayOffDeclined' | 'DaysOffCancelled'; orgId: string; requestId: string; memberUserId: string | null; byUserId: string; dates: readonly string[] }
  | { type: 'ProviderSuspended'; orgId: string; reason: string | null }
  | { type: 'CustomerWarned'; userId: string; warningId: string; reason: string; hasNote: boolean }
  | { type: 'CustomerBanned'; userId: string; reason: string; hasNote: boolean }
  | { type: 'CustomerUnbanned'; userId: string }
  | { type: 'ProviderReinstated'; orgId: string }
  | { type: 'PaymentMethodApproved'; orgId: string; kind: 'bank' | 'qris' }
  | { type: 'PaymentMethodRejected'; orgId: string; kind: 'bank' | 'qris'; reason: string; hasNote: boolean }
  | { type: 'CategorySuggestionMerged'; orgId: string }
  | { type: 'CategorySuggestionDeclined'; orgId: string; reason: string }
  | { type: 'StatementIssued'; statement: StatementFacts; month: string; amountDue: number; dueOn: string; waived: boolean }
  | { type: 'StatementReminderDue' | 'StatementProofSent' | 'StatementBookingsPaused'; statement: StatementFacts }
  | { type: 'StatementOverdue'; statement: StatementFacts; dueOn: string }
  | { type: 'StatementProofRejected'; statement: StatementFacts; overdue: boolean }
  | { type: 'StatementPaid'; statement: StatementFacts; amountDue: number };

/** A monthly admin fee statement (13.2). `round`: proofs Sernus rejected so far, one Needs action item each. */
export interface StatementFacts {
  statementId: string;
  orgId: string;
  reference: string;
  round: number;
}

export const keys = {
  accept: (bookingId: string) => `accept:${bookingId}`,
  newJob: (bookingId: string, userId: string) => `newjob:${bookingId}:${userId}`,
  photos: (bookingId: string) => `photos:${bookingId}`,
  late: (bookingId: string) => `late:${bookingId}`,
  pic: (bookingId: string) => `pic:${bookingId}`,
  refund: (bookingId: string) => `refund:${bookingId}`,
  payment: (paymentId: string) => `payment:${paymentId}`,
  reschedule: (requestId: string) => `reschedule:${requestId}`,
  dayOff: (requestId: string) => `dayoff:${requestId}`,
  chat: (conversationId: string) => `chat:${conversationId}`,
  report: (reportId: string) => `report:${reportId}`,
  refundRequest: (refundRequestId: string) => `refund-request:${refundRequestId}`,
  invoiceFix: (bookingId: string) => `invoice-fix:${bookingId}`,
  statement: (s: StatementFacts) => `statement:${s.statementId}:${s.round}`,
};

const user = (userId: string): Recipient => ({ kind: 'user', userId });
const managers = (orgId: string): Recipient => ({ kind: 'managers', orgId });

/** The facts every booking line carries. */
const about = (b: BookingFacts): Facts => ({
  ref: b.referenceNo,
  service: b.serviceTitle,
  business: b.businessName,
  customer: b.customerName,
  when: b.startsAt,
  allDay: b.allDay,
  timeZone: b.timeZone,
});

const line = (
  b: BookingFacts,
  recipient: Recipient,
  type: NotificationType,
  category: NotificationCategory,
  tone: NotificationTone,
  more: Partial<Pick<Planned, 'kind' | 'key' | 'actorUserId'>> & { facts?: Facts } = {},
): Planned => ({
  recipient,
  orgId: b.orgId,
  kind: more.kind ?? 'update',
  type,
  category,
  tone,
  link: { type: 'booking', id: b.bookingId },
  facts: { ...about(b), ...more.facts },
  key: more.key ?? null,
  actorUserId: more.actorUserId ?? null,
});

const action = (b: BookingFacts, recipient: Recipient, type: NotificationType, category: NotificationCategory, key: string, more: { facts?: Facts; actorUserId?: string | null } = {}) =>
  line(b, recipient, type, category, 'action', { ...more, kind: 'action', key });

const nothing = (): Plan => ({ add: [], resolve: [] });

/** A booking line that opens the report (the refund request and its proof live there). */
const onReport = (planned: Planned, reportId: string): Planned => ({ ...planned, category: 'report', link: { type: 'report', id: reportId } });

/** A line about a report, to one side of it. A Help report has no business: its own id stands in. */
const reportLine = (r: ReportFacts, recipient: Recipient, type: NotificationType, kind: 'update' | 'action' = 'update'): Planned => ({
  recipient,
  orgId: r.orgId ?? r.reportId,
  kind,
  type,
  category: 'report',
  tone: kind === 'action' ? 'action' : type === 'report_resolved' ? 'done' : 'info',
  link: { type: 'report', id: r.reportId },
  facts: { report: r.reference, business: r.businessName },
  key: kind === 'action' ? keys.report(r.reportId) : null,
  actorUserId: null,
});

const reporterOf = (r: ReportFacts): Recipient => user(r.reporterId);
/** The other side: the Owner and Admins of the business reported on, or the customer a business reported. */
const counterpartOf = (r: ReportFacts): Recipient | null => (r.reporterSide === 'customer' ? (r.orgId ? managers(r.orgId) : null) : r.customerId ? user(r.customerId) : null);

/** A line about a statement, to the Owner and Admins. A Needs action item is keyed by the proof round. */
const statementLine = (s: StatementFacts, type: NotificationType, tone: NotificationTone, facts: Facts = {}): Planned => ({
  recipient: managers(s.orgId),
  orgId: s.orgId,
  kind: tone === 'action' ? 'action' : 'update',
  type,
  category: 'payment',
  tone,
  link: { type: 'statement', id: s.statementId },
  facts: { ref: s.reference, ...facts },
  key: tone === 'action' ? keys.statement(s) : null,
  actorUserId: null,
});

function statementPlan(input: Extract<NotifyInput, { statement: StatementFacts }>): Plan {
  const s = input.statement;
  switch (input.type) {
    case 'StatementIssued':
      return input.waived
        ? { add: [statementLine(s, 'statement_waived', 'info', { month: input.month })], resolve: [] }
        : { add: [statementLine(s, 'statement_to_pay', 'action', { month: input.month, amount: input.amountDue, day: input.dueOn })], resolve: [] };
    case 'StatementReminderDue':
      return { add: [], resolve: [], nudge: [{ key: keys.statement(s) }] };
    case 'StatementOverdue':
      return { add: [statementLine(s, 'statement_overdue', 'problem', { day: input.dueOn })], resolve: [] };
    case 'StatementBookingsPaused':
      return { add: [statementLine(s, 'statement_bookings_paused', 'problem')], resolve: [] };
    case 'StatementProofSent':
      return { add: [], resolve: [{ key: keys.statement(s) }] };
    case 'StatementProofRejected':
      return { add: [statementLine(s, 'statement_proof_rejected', 'action', { overdue: input.overdue })], resolve: [] };
    case 'StatementPaid':
      return { add: [statementLine(s, 'statement_paid', 'done', { amount: input.amountDue })], resolve: [{ key: keys.statement(s) }] };
  }
}

function reportPlan(input: Extract<NotifyInput, { type: 'ReportMessageSent' | 'ReportResolved' }>): Plan {
  const r = input.report;
  const counterpart = counterpartOf(r);
  if (input.type === 'ReportResolved') {
    const add = [reportLine(r, reporterOf(r), 'report_resolved')];
    if (input.counterpartAsked && counterpart) add.push(reportLine(r, counterpart, 'report_resolved'));
    return { add, resolve: [{ key: keys.report(r.reportId) }] };
  }
  if (input.thread === 'reporter') return { add: [reportLine(r, reporterOf(r), 'report_reply')], resolve: [] };
  if (!counterpart) return nothing();
  if (!input.firstAsk) return { add: [reportLine(r, counterpart, 'report_reply')], resolve: [] };
  // The business answers from Needs action; a customer's list has no Needs action, so a line asking them.
  return { add: [reportLine(r, counterpart, 'report_action', counterpart.kind === 'managers' ? 'action' : 'update')], resolve: [] };
}

export function plan(input: NotifyInput): Plan {
  switch (input.type) {
    case 'BookingCreated': {
      // A quote request (12.1) waits in Quotes under the same key: the reminder nudges it, leaving Quote requested resolves it.
      const quote = input.bookingType === 'quote';
      return { add: [action(input.booking, managers(input.booking.orgId), quote ? 'quote_to_send' : 'booking_to_accept', quote ? 'quote' : 'booking', keys.accept(input.booking.bookingId))], resolve: [] };
    }
    case 'QuoteBriefEdited': {
      const b = input.booking;
      return { add: [line(b, managers(b.orgId), 'quote_brief_edited', 'quote', 'info', { actorUserId: b.customerId, facts: { datesChanged: input.datesChanged } })], resolve: [] };
    }
    case 'QuoteSent': {
      // 12.2: the customer sees only the latest revision; each one is its own line.
      const b = input.booking;
      const type = input.revision > 1 ? 'quote_revised' : 'quote_received';
      return { add: [line(b, user(b.customerId), type, 'quote', 'action', { facts: { amount: input.total, until: input.expiresAt } })], resolve: [] };
    }
    case 'BookingStatusChanged':
      return statusChanged(input);
    case 'AppointmentReminderDue': {
      const b = input.booking;
      const add = [line(b, user(b.customerId), 'appointment_soon', 'booking', 'info')];
      if (input.operatorUserId) add.push(line(b, user(input.operatorUserId), 'job_soon', 'job', 'action'));
      return { add, resolve: [] };
    }
    case 'ReviewPosted':
    case 'ReviewEdited': {
      const b = input.booking;
      // An edit matters to the provider only once they replied: they check the reply still fits.
      if (input.type === 'ReviewEdited' && !input.replied) return nothing();
      const posted = input.type === 'ReviewPosted';
      const planned = line(b, managers(b.orgId), posted ? 'new_review' : 'review_edited', 'review', posted ? 'info' : 'action', { actorUserId: b.customerId, facts: { rating: input.rating } });
      return { add: [{ ...planned, link: { type: 'review', id: input.reviewId } }], resolve: [] };
    }
    case 'ReviewReplied':
      return { add: [line(input.booking, user(input.booking.customerId), 'review_replied', 'review', 'info', { actorUserId: input.by })], resolve: [] };
    case 'ReviewFlagDecided': {
      // 13.3: both sides are told the outcome; Sernus's notes stay on the review screens.
      const b = input.booking;
      const until: Facts = input.askedUntil ? { until: input.askedUntil, timeZone: b.timeZone } : {};
      const tones = { asked: ['action', 'info'], hidden: ['problem', 'done'], kept: ['info', 'info'], unhidden: ['done', 'info'] } as const;
      const [customerTone, teamTone] = tones[input.action];
      const forTeam = line(b, managers(b.orgId), `review_flag_${input.action}`, 'review', teamTone, { facts: { ...until, hasNote: input.providerNote } });
      return {
        add: [
          line(b, user(b.customerId), `review_${input.action}`, 'review', customerTone, { facts: { flagReason: input.reason, ...until, hasNote: input.customerNote } }),
          { ...forTeam, link: { type: 'review', id: input.reviewId } },
        ],
        resolve: [],
      };
    }
    case 'BookingPendingReminder':
      return { add: [], resolve: [], nudge: [{ key: keys.accept(input.bookingId) }] };
    case 'PaymentConfirmReminderDue':
      return { add: [], resolve: [], nudge: [{ key: keys.payment(input.paymentId) }] };
    case 'OperatorAssigned': {
      const b = input.booking;
      const add = [action(b, user(input.operatorUserId), 'new_job', 'job', keys.newJob(b.bookingId, input.operatorUserId))];
      if (!input.previousUserId || input.previousUserId === input.operatorUserId) return { add, resolve: [] };
      add.push(line(b, user(input.previousUserId), 'job_unassigned', 'team', 'info'));
      return { add, resolve: [{ key: keys.newJob(b.bookingId, input.previousUserId) }] };
    }
    case 'PicAssigned': {
      // 12.4: the customer sees the PIC's name only; whoever made the change doesn't get their own update.
      const b = input.booking;
      const changed = input.previousUserId !== null;
      const facts = { name: input.picName };
      const add = [
        action(b, user(input.picUserId), 'pic_new', 'job', keys.newJob(b.bookingId, input.picUserId)),
        line(b, user(b.customerId), changed ? 'pic_changed' : 'pic_assigned', 'booking', 'info', { facts }),
        line(b, managers(b.orgId), changed ? 'team_pic_changed' : 'team_pic_assigned', 'job', 'info', { actorUserId: input.byUserId, facts }),
      ];
      const resolve = [{ key: keys.pic(b.bookingId) }];
      if (input.previousUserId && input.previousUserId !== input.picUserId) {
        add.push(line(b, user(input.previousUserId), 'pic_removed', 'team', 'info'));
        resolve.push({ key: keys.newJob(b.bookingId, input.previousUserId) });
      }
      return { add, resolve };
    }
    case 'PicReminderDue': {
      // One Needs action item per job; the second reminder pushes it again (a new line is never pushed twice).
      const b = input.booking;
      return { add: [action(b, managers(b.orgId), 'pic_missing', 'job', keys.pic(b.bookingId))], resolve: [], nudge: [{ key: keys.pic(b.bookingId) }] };
    }
    case 'JobEvidenceAdded':
      return { add: [], resolve: [{ key: keys.photos(input.booking.bookingId) }] };
    case 'RescheduleRequested': {
      const b = input.booking;
      const facts = { when: input.startsAt, allDay: input.allDay };
      return { add: [action(b, managers(b.orgId), 'reschedule_to_answer', 'booking', keys.reschedule(input.requestId), { facts })], resolve: [] };
    }
    case 'RescheduleRequestClosed': {
      const b = input.booking;
      const resolve = [{ key: keys.reschedule(input.requestId) }];
      if (input.outcome === 'declined') return { add: [line(b, user(b.customerId), 'reschedule_declined', 'booking', 'problem')], resolve };
      if (input.outcome === 'expired') return { add: [line(b, user(b.customerId), 'reschedule_expired', 'booking', 'problem')], resolve };
      // Accepted: BookingRescheduled carries the new time. Withdrawn or closed: nothing to tell.
      return { add: [], resolve };
    }
    case 'BookingRescheduled': {
      if (!input.requestId) return nothing();
      const b = input.booking;
      const facts = { when: input.startsAt, allDay: input.allDay };
      const add = [line(b, user(b.customerId), 'reschedule_accepted', 'booking', 'done', { facts })];
      if (input.operatorUserId) add.push(line(b, user(input.operatorUserId), 'job_rescheduled', 'job', 'info', { facts }));
      return { add, resolve: [] };
    }
    case 'TripRunningLate': {
      const b = input.booking;
      return { add: [action(b, managers(b.orgId), 'running_late', 'job', keys.late(b.bookingId), { facts: { operator: input.operatorName } })], resolve: [] };
    }
    case 'InvoiceIssued': {
      // 12.5: the customer pays the balance (the total minus a deposit); nothing left to pay, nothing to ask.
      // A reopened invoice sent again (13.1) closes its Fix the invoice item.
      const resolve = [{ key: keys.invoiceFix(input.booking.bookingId) }];
      if (input.balance === 0) return { add: [], resolve };
      return { add: [line(input.booking, user(input.booking.customerId), 'invoice_ready', 'payment', 'action', { facts: { amount: input.balance } })], resolve };
    }
    case 'InvoiceReopened': {
      const b = input.booking;
      return { add: [line(b, user(b.customerId), 'invoice_reopened', 'payment', 'info'), action(b, managers(b.orgId), 'invoice_to_fix', 'payment', keys.invoiceFix(b.bookingId))], resolve: [] };
    }
    case 'ReportMessageSent':
    case 'ReportResolved':
      return reportPlan(input);
    case 'RefundRequested': {
      const b = input.booking;
      const item = action(b, managers(b.orgId), 'refund_requested', 'payment', keys.refundRequest(input.refundRequestId), { facts: { amount: input.amount, day: input.payBy } });
      return { add: [onReport(item, input.reportId)], resolve: [] };
    }
    case 'RefundRequestReminderDue':
      return { add: [], resolve: [], nudge: [{ key: keys.refundRequest(input.refundRequestId) }] };
    case 'RefundRequestPaid': {
      const b = input.booking;
      const sent = line(b, user(b.customerId), 'report_refund_sent', 'payment', 'done', { facts: { amount: input.amount, byProvider: input.byProvider } });
      return { add: [onReport(sent, input.reportId)], resolve: [{ key: keys.refundRequest(input.refundRequestId) }] };
    }
    case 'ReportPaymentAction':
      // Marked received: billing's PaymentConfirmed tells both sides.
      if (input.action === 'mark_received') return nothing();
      return { add: [line(input.booking, user(input.booking.customerId), 'pay_by_transfer', 'payment', 'action')], resolve: [] };
    case 'RefundDue': {
      const b = input.booking;
      return { add: [action(b, managers(b.orgId), 'refund_due', 'payment', keys.refund(b.bookingId), { facts: { amount: input.amount, until: input.dueBy } })], resolve: [] };
    }
    case 'RefundReminderDue':
      return { add: [], resolve: [], nudge: [{ key: keys.refund(input.booking.bookingId) }] };
    case 'RefundRecorded': {
      const b = input.booking;
      return { add: [line(b, user(b.customerId), 'refund_sent', 'payment', 'done', { actorUserId: input.byUserId, facts: { amount: input.amount } })], resolve: [{ key: keys.refund(b.bookingId) }] };
    }
    case 'PaymentReminderDue':
      return { add: [line(input.booking, user(input.booking.customerId), 'payment_reminder', 'payment', 'action', { facts: { amount: input.total, n: input.n } })], resolve: [] };
    case 'PaymentSubmitted': {
      const b = input.booking;
      const key = keys.payment(input.paymentId);
      const facts = { amount: input.amount, method: input.method };
      if (input.method !== 'cash') return { add: [action(b, managers(b.orgId), 'proof_to_confirm', 'payment', key, { facts })], resolve: [] };
      // Only the member who did the job confirms cash.
      if (!input.operatorUserId) return nothing();
      return { add: [action(b, user(input.operatorUserId), 'cash_to_confirm', 'payment', key, { facts })], resolve: [] };
    }
    case 'PaymentConfirmed': {
      const b = input.booking;
      const facts = { amount: input.amount, deposit: input.deposit };
      return {
        add: [line(b, user(b.customerId), 'payment_confirmed', 'payment', 'done', { facts }), line(b, managers(b.orgId), 'payment_received', 'payment', 'done', { facts })],
        resolve: [{ key: keys.payment(input.paymentId) }],
      };
    }
    case 'DepositReminderDue':
      return { add: [line(input.booking, user(input.booking.customerId), 'deposit_reminder', 'payment', 'action', { facts: { amount: input.amount, until: input.dueBy } })], resolve: [] };
    case 'PaymentRejected':
      return {
        add: [line(input.booking, user(input.booking.customerId), 'payment_rejected', 'payment', 'problem', { facts: { reason: input.reason } })],
        resolve: [{ key: keys.payment(input.paymentId) }],
      };
    case 'CashNotReceived':
      // The case goes to Sernus (13.1); the operator's item is done.
      return { add: [], resolve: [{ key: keys.payment(input.paymentId) }] };
    case 'MessageSent': {
      const fromCustomer = input.senderRole === 'customer';
      const recipient = fromCustomer ? managers(input.orgId) : user(input.customerId);
      const chat: Planned = {
        recipient,
        orgId: input.orgId,
        kind: 'update',
        type: 'chat_message',
        category: 'chat',
        tone: 'info',
        link: { type: 'conversation', id: input.conversationId },
        facts: { from: fromCustomer ? input.customerName : input.businessName },
        key: keys.chat(input.conversationId),
        collapse: true,
        actorUserId: input.senderId,
      };
      return { add: [chat], resolve: [] };
    }
    case 'MemberJoined':
      if (input.role === 'owner') return nothing();
      return {
        add: [
          {
            recipient: managers(input.orgId),
            orgId: input.orgId,
            kind: 'update',
            type: 'member_joined',
            category: 'team',
            tone: 'info',
            link: { type: 'team', id: input.orgId },
            facts: { name: input.name, role: input.role },
            key: null,
            actorUserId: input.userId,
          },
        ],
        resolve: [],
      };
    case 'DayOffRequested':
      return {
        add: [
          {
            recipient: managers(input.orgId),
            orgId: input.orgId,
            kind: 'action',
            type: 'day_off_to_answer',
            category: 'team',
            tone: 'action',
            link: { type: 'day_off_request', id: input.requestId },
            facts: { name: input.memberName, dates: input.dates },
            key: keys.dayOff(input.requestId),
            actorUserId: input.memberUserId,
          },
        ],
        resolve: [],
      };
    case 'ProviderSuspended':
    case 'ProviderReinstated': {
      const suspended = input.type === 'ProviderSuspended';
      return {
        add: [
          {
            recipient: managers(input.orgId),
            orgId: input.orgId,
            kind: 'update',
            type: suspended ? 'business_suspended' : 'business_reinstated',
            category: 'booking',
            tone: suspended ? 'problem' : 'done',
            link: { type: 'business', id: input.orgId },
            facts: suspended ? { reason: input.reason } : {},
            key: null,
            actorUserId: null,
          },
        ],
        resolve: [],
      };
    }
    case 'PaymentMethodApproved':
    case 'PaymentMethodRejected': {
      // 13.3: who sees the payment methods and can act on them; Sernus's note stays in the app.
      const approved = input.type === 'PaymentMethodApproved';
      return {
        add: [
          {
            recipient: managers(input.orgId),
            orgId: input.orgId,
            kind: 'update',
            type: approved ? 'payment_method_approved' : 'payment_method_rejected',
            category: 'booking',
            tone: approved ? 'done' : 'problem',
            link: { type: 'payment_methods', id: input.orgId },
            facts: approved ? { methodKind: input.kind } : { methodKind: input.kind, paymentRejectReason: input.reason, hasNote: input.hasNote },
            key: null,
            actorUserId: null,
          },
        ],
        resolve: [],
      };
    }
    case 'CategorySuggestionMerged':
    case 'CategorySuggestionDeclined': {
      // 13.3: who edits the business's basics; the suggestion text stays off the line.
      const merged = input.type === 'CategorySuggestionMerged';
      return {
        add: [
          {
            recipient: managers(input.orgId),
            orgId: input.orgId,
            kind: 'update',
            type: merged ? 'category_suggestion_merged' : 'category_suggestion_declined',
            category: 'booking',
            tone: merged ? 'done' : 'problem',
            link: { type: 'business', id: input.orgId },
            facts: merged ? {} : { suggestionDeclineReason: input.reason },
            key: null,
            actorUserId: null,
          },
        ],
        resolve: [],
      };
    }
    case 'CustomerWarned':
    case 'CustomerBanned':
    case 'CustomerUnbanned': {
      // 13.3: about the account, not a business; the user id stands in for the business (no team reads it).
      const types = { CustomerWarned: 'account_warned', CustomerBanned: 'account_banned', CustomerUnbanned: 'account_unbanned' } as const;
      const facts: Facts = input.type === 'CustomerUnbanned' ? {} : { sanctionReason: input.reason, hasNote: input.hasNote };
      return {
        add: [
          {
            recipient: user(input.userId),
            orgId: input.userId,
            kind: 'update',
            type: types[input.type],
            category: 'booking',
            tone: input.type === 'CustomerUnbanned' ? 'done' : 'problem',
            link: { type: 'account', id: input.userId },
            facts,
            key: null,
            actorUserId: null,
          },
        ],
        resolve: [],
      };
    }
    case 'StatementIssued':
    case 'StatementReminderDue':
    case 'StatementOverdue':
    case 'StatementBookingsPaused':
    case 'StatementProofSent':
    case 'StatementProofRejected':
    case 'StatementPaid':
      return statementPlan(input);
    case 'DaysOffSet':
    case 'DayOffDeclined':
    case 'DaysOffCancelled': {
      const resolve = [{ key: keys.dayOff(input.requestId) }];
      // Their own change (a withdrawal, or days they set themselves) needs no line.
      if (input.type === 'DaysOffCancelled' || !input.memberUserId || input.memberUserId === input.byUserId) return { add: [], resolve };
      const type = input.type === 'DaysOffSet' ? 'days_off_approved' : 'days_off_declined';
      return {
        add: [
          {
            recipient: user(input.memberUserId),
            orgId: input.orgId,
            kind: 'update',
            type,
            category: 'team',
            tone: input.type === 'DaysOffSet' ? 'done' : 'problem',
            link: { type: 'day_off_request', id: input.requestId },
            facts: { dates: input.dates },
            key: null,
            actorUserId: input.byUserId,
          },
        ],
        resolve,
      };
    }
  }
}

function statusChanged(input: Extract<NotifyInput, { type: 'BookingStatusChanged' }>): Plan {
  const b = input.booking;
  const add: Planned[] = [];
  const resolve: Resolution[] = [];
  const actor = { actorUserId: input.actorId };
  const opFacts = { operator: input.operatorName ?? input.actorName };
  /** The member on the job, unless they caused it themselves. */
  const toOperator = (p: (u: string) => Planned) => {
    if (input.operatorUserId && input.operatorUserId !== input.actorId) add.push(p(input.operatorUserId));
  };

  if (input.from === 'pending' || input.from === 'quote_requested') resolve.push({ key: keys.accept(b.bookingId) });
  // Sernus suspended the business (13.3): its unconfirmed work is cancelled; the customer is told.
  if (input.to === 'cancelled' && input.cancellation === 'provider_suspended') {
    add.push(line(b, user(b.customerId), 'booking_provider_unavailable', input.bookingType === 'quote' ? 'quote' : 'booking', 'problem'));
    return { add, resolve };
  }
  // Sernus banned the customer (13.3): the customer gets the cancel line, the Owner and Admins learn it was a ban.
  if (input.to === 'cancelled' && input.cancellation === 'customer_banned') {
    const category = input.bookingType === 'quote' ? 'quote' : 'booking';
    add.push(line(b, user(b.customerId), 'booking_cancelled_ban', category, 'problem'));
    add.push(line(b, managers(b.orgId), 'team_booking_customer_banned', category, 'info'));
    return { add, resolve };
  }
  // A quote request ending before a quote was accepted (12.1): its own words, under Quotes.
  if (input.bookingType === 'quote' && input.to === 'cancelled' && (input.from === 'quote_requested' || input.from === 'quote_sent')) {
    if (input.cancellation === 'declined') add.push(line(b, user(b.customerId), 'quote_request_declined', 'quote', 'problem', actor));
    if (input.cancellation === 'auto_cancelled') add.push(line(b, user(b.customerId), 'quote_request_expired', 'quote', 'problem'));
    if (input.cancellation === 'by_customer') add.push(line(b, managers(b.orgId), 'quote_request_withdrawn', 'quote', 'problem', actor));
    return { add, resolve };
  }
  // A sent quote nobody accepted by its expiry (12.2).
  if (input.from === 'quote_sent' && input.to === 'expired') {
    add.push(line(b, user(b.customerId), 'quote_expired', 'quote', 'problem'));
    add.push(line(b, managers(b.orgId), 'team_quote_expired', 'quote', 'problem'));
    return { add, resolve };
  }
  // An accepted quote (12.3): booked straight away, or a deposit is due first.
  if (input.from === 'quote_sent' && (input.to === 'booked' || input.to === 'deposit_due')) {
    add.push(line(b, managers(b.orgId), 'quote_accepted', 'quote', 'done', { ...actor, facts: { deposit: input.to === 'deposit_due' } }));
    return { add, resolve };
  }
  // A deposit not paid in time (12.3); other cancellations from Deposit due read as any booking's.
  if (input.from === 'deposit_due' && input.to === 'cancelled' && input.cancellation === 'auto_cancelled') {
    add.push(line(b, user(b.customerId), 'deposit_expired', 'booking', 'problem'));
    add.push(line(b, managers(b.orgId), 'team_deposit_expired', 'booking', 'problem'));
    return { add, resolve };
  }
  if (input.from === 'booked' && input.operatorUserId) resolve.push({ key: keys.newJob(b.bookingId, input.operatorUserId) });
  if (input.from === 'on_the_way') resolve.push({ key: keys.late(b.bookingId) });
  if (input.from === 'on_progress') resolve.push({ key: keys.photos(b.bookingId) });

  switch (input.to) {
    case 'booked':
      if (input.from === 'pending') add.push(line(b, user(b.customerId), 'booking_confirmed', 'booking', 'done', actor));
      break;
    case 'on_the_way':
      add.push(line(b, user(b.customerId), 'operator_on_the_way', 'job', 'info', { ...actor, facts: opFacts }));
      add.push(line(b, managers(b.orgId), 'team_job_on_the_way', 'job', 'info', { ...actor, facts: opFacts }));
      break;
    case 'on_progress':
      add.push(line(b, user(b.customerId), 'job_started', 'job', 'info', { ...actor, facts: opFacts }));
      add.push(line(b, managers(b.orgId), 'team_job_started', 'job', 'info', { ...actor, facts: opFacts }));
      if (input.operatorUserId) add.push(action(b, user(input.operatorUserId), 'photos_needed', 'photos', keys.photos(b.bookingId)));
      break;
    case 'finished':
      add.push(line(b, managers(b.orgId), 'team_job_finished', 'job', 'done', { ...actor, facts: opFacts }));
      break;
    case 'completed':
      // Leave a review opens (11.1): a quiet line, no push.
      add.push(line(b, user(b.customerId), 'review_request', 'review', 'action'));
      break;
    case 'cancelled':
      switch (input.cancellation) {
        case 'declined':
          add.push(line(b, user(b.customerId), 'booking_declined', 'booking', 'problem', actor));
          break;
        case 'auto_cancelled':
          add.push(line(b, user(b.customerId), 'booking_expired', 'booking', 'problem'));
          break;
        case 'by_provider':
          if (input.refund) {
            // 12.5: a quote cancelled after its deposit says what goes back; the other managers see it too.
            const facts = { amount: input.refund.amount };
            add.push(line(b, user(b.customerId), input.refund.amount > 0 ? 'booking_cancelled_refund' : 'booking_cancelled_no_refund', 'booking', 'problem', { ...actor, facts }));
            toOperator((u) => line(b, user(u), 'job_cancelled', 'job', 'problem', actor));
            add.push(line(b, managers(b.orgId), 'team_booking_cancelled', 'booking', 'problem', { ...actor, facts }));
            break;
          }
          add.push(line(b, user(b.customerId), 'booking_cancelled_by_provider', 'booking', 'problem', actor));
          toOperator((u) => line(b, user(u), 'job_cancelled', 'job', 'problem', actor));
          break;
        case 'customer_not_there':
          add.push(line(b, user(b.customerId), 'booking_no_show', 'booking', 'problem', actor));
          toOperator((u) => line(b, user(u), 'job_cancelled', 'job', 'problem', actor));
          break;
        case 'by_customer':
          add.push(line(b, managers(b.orgId), 'booking_cancelled_by_customer', 'booking', 'problem', actor));
          toOperator((u) => line(b, user(u), 'job_cancelled', 'job', 'problem', actor));
          break;
        case 'technician_didnt_come':
          add.push(line(b, managers(b.orgId), 'technician_didnt_come', 'booking', 'problem', actor));
          toOperator((u) => line(b, user(u), 'job_cancelled', 'job', 'problem', actor));
          break;
        default:
          break;
      }
      break;
    default:
      break;
  }
  return { add, resolve };
}
