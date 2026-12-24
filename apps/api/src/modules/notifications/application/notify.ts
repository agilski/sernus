import { Inject, Injectable } from '@nestjs/common';
import type { BookingStatus, PaymentMethod, PaymentRejectReason, ProviderMemberRole, RescheduleRequestStatus } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/id.js';
import { plan, type BookingFacts, type NotifyInput, type ReportFacts, type StatementFacts } from '../domain/notification-rules.js';
import { NOTIFICATION_FACTS, NOTIFICATION_SIGNAL, NOTIFICATION_STORE, type NotificationFacts, type NotificationSignal, type NotificationStore } from './ports/notification.ports.js';
import { Pushes } from './pushes.js';

/** A committed outbox event, as the handler gets it. */
export interface IncomingEvent {
  eventId: string;
  type: string;
  payload: unknown;
  occurredAt: string;
}

/** The events notifications listens to (one outbox handler each: `notifications.notify`). */
export const NOTIFY_EVENTS = [
  'BookingCreated',
  'BookingStatusChanged',
  'QuoteBriefEdited',
  'QuoteSent',
  'OperatorAssigned',
  'PicAssigned',
  'PicReminderDue',
  'JobEvidenceAdded',
  'RescheduleRequested',
  'RescheduleRequestClosed',
  'BookingRescheduled',
  'TripRunningLate',
  'InvoiceIssued',
  'RefundDue',
  'RefundReminderDue',
  'RefundRecorded',
  'PaymentReminderDue',
  'PaymentSubmitted',
  'PaymentConfirmed',
  'PaymentRejected',
  'CashNotReceived',
  'MessageSent',
  'MemberJoined',
  'DayOffRequested',
  'DaysOffSet',
  'DayOffDeclined',
  'DaysOffCancelled',
  'AppointmentReminderDue',
  'BookingPendingReminder',
  'PaymentConfirmReminderDue',
  'DepositReminderDue',
  'ReviewPosted',
  'ReviewEdited',
  'ReviewReplied',
  'ReviewFlagDecided',
  'ReportMessageSent',
  'ReportResolved',
  'ReportPaymentAction',
  'RefundRequested',
  'RefundRequestReminderDue',
  'RefundRequestPaid',
  'InvoiceReopened',
  'ProviderSuspended',
  'ProviderReinstated',
  'StatementIssued',
  'StatementReminderDue',
  'StatementOverdue',
  'StatementBookingsPaused',
  'StatementProofSent',
  'StatementProofRejected',
  'StatementPaid',
  'CustomerWarned',
  'CustomerBanned',
  'CustomerUnbanned',
  'PaymentMethodApproved',
  'PaymentMethodRejected',
  'CategorySuggestionMerged',
  'CategorySuggestionDeclined',
] as const;

// The payload fields read here (each event's owner publishes more; ids and codes only).
type Payload = {
  bookingId: string;
  orgId: string;
  customerId: string;
  type: 'standard' | 'quote';
  from: BookingStatus | null;
  /** BookingStatusChanged: the new status; BookingRescheduled: the new time. */
  to: BookingStatus | { startsAt: string; allDay: boolean };
  actorKind: 'customer' | 'member' | 'system';
  actorId: string | null;
  cancellation: Extract<NotifyInput, { type: 'BookingStatusChanged' }>['cancellation'];
  memberId: string;
  previousMemberId: string | null;
  /** Who assigned the operator or PIC. */
  assignedBy: string;
  operatorMemberId: string;
  requestId: string | null;
  startsAt: string;
  allDay: boolean;
  outcome: Exclude<RescheduleRequestStatus, 'pending'>;
  status: BookingStatus;
  total: number;
  amount: number;
  n: number;
  paymentId: string;
  method: PaymentMethod;
  reason: PaymentRejectReason;
  conversationId: string;
  senderId: string;
  senderRole: 'customer' | ProviderMemberRole;
  userId: string;
  role: ProviderMemberRole;
  dates: string[];
  by: string;
  reviewId: string;
  rating: number;
  replied: boolean;
  datesChanged: boolean;
  revision: number;
  expiresAt: string;
  purpose: 'invoice' | 'deposit';
  dueBy: string;
  /** InvoiceIssued (12.5): what is left to pay after a deposit; absent on older events. */
  balance: number;
  /** BookingStatusChanged (12.5): a quote cancelled after its deposit. */
  refund: { amount: number } | null;
  /** Reports (13.1). */
  reportId: string;
  reference: string;
  reporterId: string;
  reporterSide: 'customer' | 'provider';
  thread: 'reporter' | 'counterpart';
  firstAsk: boolean;
  counterpartAsked: boolean;
  action: 'ask_to_pay' | 'mark_received';
  refundRequestId: string;
  payBy: string;
  byProvider: boolean;
  /** Statements (13.2). */
  statementId: string;
  round: number;
  month: string;
  amountDue: number;
  dueOn: string;
  waived: boolean;
  overdue: boolean;
};

/**
 * Listens to domain events (outbox, at least once) and stores who gets what: the rules are in
 * `notification-rules`, this gathers their facts. Lines are kept once per event and recipient, so a
 * redelivery does nothing; a Needs action item whose work is already done never opens.
 */
@Injectable()
export class NotifyUseCase {
  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: NotificationStore,
    @Inject(NOTIFICATION_FACTS) private readonly facts: NotificationFacts,
    @Inject(NOTIFICATION_SIGNAL) private readonly signal: NotificationSignal,
    private readonly pushes: Pushes,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async handle(event: IncomingEvent): Promise<void> {
    const input = await this.input(event.type, event.payload as Payload);
    if (!input) return;
    const { add, resolve, nudge = [] } = plan(input);
    const at = this.clock.now();
    const stored = await this.store.add(add.map((planned) => ({ id: newId(), eventId: event.eventId, at, planned })));
    if (resolve.length > 0) await this.store.resolve(resolve.map((r) => r.key), at);
    if (stored.length > 0) this.signal.created(stored);
    // Push (10.2): each new line, and for a reminder the items it is about that are still open.
    // A line this event just added is pushed once, as new, never again as a nudge.
    const added = new Set(stored.map((row) => row.id));
    const nudged = nudge.length > 0 ? (await this.store.openByKeys(nudge.map((n) => n.key))).filter((row) => !added.has(row.id)) : [];
    const items = [...stored.map((row) => ({ row, nudge: false })), ...nudged.map((row) => ({ row, nudge: true }))];
    if (items.length > 0) await this.pushes.queue(items, event.eventId);
  }

  private async input(type: string, p: Payload): Promise<NotifyInput | null> {
    switch (type) {
      case 'BookingCreated':
        return this.withBooking(p, (booking) => ({ type, booking, bookingType: p.type }));
      case 'BookingStatusChanged':
        return this.withBooking(p, async (booking) => {
          const operator = await this.facts.operatorOf(booking.bookingId, booking.orgId);
          const actorName = p.actorId ? ((await this.facts.names([p.actorId])).get(p.actorId) ?? null) : null;
          return {
            type,
            booking,
            bookingType: p.type,
            from: p.from,
            to: p.to as BookingStatus,
            actorKind: p.actorKind,
            actorId: p.actorId,
            actorName,
            cancellation: p.cancellation ?? null,
            operatorUserId: operator?.userId ?? null,
            operatorName: operator?.name ?? null,
            refund: p.refund ? { amount: p.refund.amount } : null,
          };
        });
      case 'QuoteBriefEdited':
        return this.withBooking(p, (booking) => ({ type, booking, datesChanged: p.datesChanged }));
      case 'QuoteSent':
        return this.withBooking(p, (booking) => ({ type, booking, revision: p.revision, total: p.total, expiresAt: p.expiresAt }));
      case 'OperatorAssigned':
        return this.withBooking(p, async (booking) => {
          const operatorUserId = await this.facts.memberUserId(p.orgId, p.memberId);
          if (!operatorUserId) return null;
          const previousUserId = p.previousMemberId ? await this.facts.memberUserId(p.orgId, p.previousMemberId) : null;
          return { type, booking, operatorUserId, previousUserId };
        });
      case 'PicAssigned':
        return this.withBooking(p, async (booking) => {
          const picUserId = await this.facts.memberUserId(p.orgId, p.memberId);
          if (!picUserId) return null;
          const previousUserId = p.previousMemberId ? await this.facts.memberUserId(p.orgId, p.previousMemberId) : null;
          const picName = (await this.facts.names([picUserId])).get(picUserId) ?? null;
          return { type, booking, picUserId, picName, previousUserId, byUserId: p.assignedBy };
        });
      case 'PicReminderDue':
        return this.withBooking(p, (booking) => ({ type, booking }));
      case 'JobEvidenceAdded':
        return this.withBooking(p, (booking) => ({ type, booking }));
      case 'RescheduleRequested':
        return this.withBooking(p, (booking) => ({ type, booking, requestId: p.requestId!, startsAt: p.startsAt, allDay: p.allDay }));
      case 'RescheduleRequestClosed':
        return this.withBooking(p, (booking) => ({ type, booking, requestId: p.requestId!, outcome: p.outcome }));
      case 'BookingRescheduled':
        return this.withBooking(p, async (booking) => {
          const operator = await this.facts.operatorOf(booking.bookingId, booking.orgId);
          const time = p.to as { startsAt: string; allDay: boolean };
          return { type, booking, requestId: p.requestId, startsAt: time.startsAt, allDay: time.allDay, status: p.status, operatorUserId: operator?.userId ?? null };
        });
      case 'TripRunningLate':
        return this.withBooking(p, async (booking) => {
          const userId = await this.facts.memberUserId(p.orgId, p.operatorMemberId);
          const operatorName = userId ? ((await this.facts.names([userId])).get(userId) ?? null) : null;
          return { type, booking, operatorName };
        });
      case 'AppointmentReminderDue':
        return this.withBooking(p, async (booking) => ({ type, booking, operatorUserId: (await this.facts.operatorOf(booking.bookingId, booking.orgId))?.userId ?? null }));
      case 'ReviewPosted':
        return this.withBooking(p, (booking) => ({ type, booking, reviewId: p.reviewId, rating: p.rating }));
      case 'ReviewEdited':
        return this.withBooking(p, (booking) => ({ type, booking, reviewId: p.reviewId, rating: p.rating, replied: p.replied }));
      case 'ReviewReplied':
        return this.withBooking(p, (booking) => ({ type, booking, by: p.by }));
      case 'ReviewFlagDecided': {
        // reviews' event (13.3), typed here: ids, codes, the ask deadline and whether each side has a note.
        const d = p as unknown as Omit<Extract<NotifyInput, { type: 'ReviewFlagDecided' }>, 'type' | 'booking'>;
        return this.withBooking(p, (booking) => ({
          type,
          booking,
          reviewId: d.reviewId,
          action: d.action,
          reason: d.reason,
          askedUntil: d.askedUntil,
          customerNote: d.customerNote,
          providerNote: d.providerNote,
        }));
      }
      case 'BookingPendingReminder':
        return { type, bookingId: p.bookingId };
      case 'PaymentConfirmReminderDue':
        return { type, paymentId: p.paymentId };
      case 'InvoiceIssued':
        return this.withBooking(p, (booking) => ({ type, booking, total: p.total, balance: p.balance ?? p.total }));
      case 'RefundDue':
        return this.withBooking(p, (booking) => ({ type, booking, amount: p.amount, dueBy: p.dueBy }));
      case 'RefundReminderDue':
        return this.withBooking(p, (booking) => ({ type, booking }));
      case 'RefundRecorded':
        return this.withBooking(p, (booking) => ({ type, booking, amount: p.amount, byUserId: p.by }));
      case 'PaymentReminderDue':
        return this.withBooking(p, (booking) => ({ type, booking, n: p.n, total: p.amount }));
      case 'PaymentSubmitted':
        return this.withBooking(p, async (booking) => {
          const operator = p.method === 'cash' ? await this.facts.operatorOf(booking.bookingId, booking.orgId) : null;
          return { type, booking, paymentId: p.paymentId, method: p.method, amount: p.amount, operatorUserId: operator?.userId ?? null };
        });
      case 'PaymentConfirmed':
        return this.withBooking(p, (booking) => ({ type, booking, paymentId: p.paymentId, amount: p.amount, deposit: p.purpose === 'deposit' }));
      case 'DepositReminderDue':
        return this.withBooking(p, (booking) => ({ type, booking, amount: p.amount, dueBy: p.dueBy }));
      case 'PaymentRejected':
        return this.withBooking(p, (booking) => ({ type, booking, paymentId: p.paymentId, reason: p.reason }));
      case 'CashNotReceived':
        return this.withBooking(p, (booking) => ({ type, booking, paymentId: p.paymentId }));
      case 'ReportMessageSent':
        return { type, report: await this.report(p), thread: p.thread, firstAsk: p.firstAsk };
      case 'ReportResolved':
        return { type, report: await this.report(p), counterpartAsked: p.counterpartAsked };
      case 'ReportPaymentAction':
        return this.withBooking(p, (booking) => ({ type, booking, action: p.action }));
      case 'RefundRequested':
        return this.withBooking(p, (booking) => ({ type, booking, reportId: p.reportId, refundRequestId: p.refundRequestId, amount: p.amount, payBy: p.payBy }));
      case 'RefundRequestReminderDue':
        return { type, refundRequestId: p.refundRequestId };
      case 'RefundRequestPaid':
        return this.withBooking(p, (booking) => ({ type, booking, reportId: p.reportId, refundRequestId: p.refundRequestId, amount: p.amount, byProvider: p.byProvider }));
      case 'InvoiceReopened':
        return this.withBooking(p, (booking) => ({ type, booking }));
      case 'MessageSent': {
        const [businessName, names] = await Promise.all([this.facts.businessName(p.orgId), this.facts.names([p.customerId])]);
        return {
          type,
          conversationId: p.conversationId,
          orgId: p.orgId,
          customerId: p.customerId,
          senderId: p.senderId,
          senderRole: p.senderRole,
          businessName,
          customerName: names.get(p.customerId) ?? null,
        };
      }
      case 'MemberJoined':
        return { type, orgId: p.orgId, userId: p.userId, role: p.role, name: (await this.facts.names([p.userId])).get(p.userId) ?? null };
      case 'DayOffRequested': {
        const memberUserId = await this.facts.memberUserId(p.orgId, p.memberId);
        const memberName = memberUserId ? ((await this.facts.names([memberUserId])).get(memberUserId) ?? null) : null;
        return { type, orgId: p.orgId, requestId: p.requestId!, memberUserId, memberName, dates: p.dates };
      }
      case 'DaysOffSet':
      case 'DayOffDeclined':
      case 'DaysOffCancelled':
        return { type, orgId: p.orgId, requestId: p.requestId!, memberUserId: await this.facts.memberUserId(p.orgId, p.memberId), byUserId: p.by, dates: p.dates };
      case 'ProviderSuspended':
        return { type, orgId: p.orgId, reason: await this.facts.suspensionReason(p.orgId) };
      case 'ProviderReinstated':
        return { type, orgId: p.orgId };
      case 'StatementIssued':
        return { type, statement: this.statement(p), month: p.month, amountDue: p.amountDue, dueOn: p.dueOn, waived: p.waived };
      case 'StatementReminderDue':
      case 'StatementProofSent':
      case 'StatementBookingsPaused':
        return { type, statement: this.statement(p) };
      case 'StatementOverdue':
        return { type, statement: this.statement(p), dueOn: p.dueOn };
      case 'StatementProofRejected':
        return { type, statement: this.statement(p), overdue: p.overdue };
      case 'StatementPaid':
        return { type, statement: this.statement(p), amountDue: p.amountDue };
      case 'CustomerWarned': {
        const d = p as unknown as { warningId: string; reason: string; hasNote: boolean };
        return { type, userId: p.userId, warningId: d.warningId, reason: d.reason, hasNote: d.hasNote };
      }
      case 'CustomerBanned': {
        const d = p as unknown as { reason: string; hasNote: boolean };
        return { type, userId: p.userId, reason: d.reason, hasNote: d.hasNote };
      }
      case 'CustomerUnbanned':
        return { type, userId: p.userId };
      case 'PaymentMethodApproved':
      case 'PaymentMethodRejected': {
        const d = p as unknown as { kind: 'bank' | 'qris'; reason: string; hasNote: boolean };
        return type === 'PaymentMethodApproved'
          ? { type, orgId: p.orgId, kind: d.kind }
          : { type, orgId: p.orgId, kind: d.kind, reason: d.reason, hasNote: d.hasNote };
      }
      case 'CategorySuggestionMerged':
        return { type, orgId: p.orgId };
      case 'CategorySuggestionDeclined':
        return { type, orgId: p.orgId, reason: (p as unknown as { reason: string }).reason };
      default:
        return null;
    }
  }

  private statement(p: Payload): StatementFacts {
    return { statementId: p.statementId, orgId: p.orgId, reference: p.reference, round: p.round ?? 0 };
  }

  private async report(p: Payload): Promise<ReportFacts> {
    return {
      reportId: p.reportId,
      reference: p.reference,
      reporterId: p.reporterId,
      reporterSide: p.reporterSide,
      orgId: p.orgId ?? null,
      customerId: p.customerId ?? null,
      businessName: p.orgId ? await this.facts.businessName(p.orgId) : null,
    };
  }

  /** A booking that can't be found (deleted, never committed) is skipped rather than retried. */
  private async withBooking(p: Payload, build: (booking: BookingFacts) => NotifyInput | null | Promise<NotifyInput | null>): Promise<NotifyInput | null> {
    const booking = await this.facts.booking(p.bookingId);
    return booking ? build(booking) : null;
  }
}
