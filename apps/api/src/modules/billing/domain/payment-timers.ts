import type { InvoiceStatus, PaymentMethod } from '@sernus/contracts';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { OPEN_PAYMENT, type PaymentProps } from './payment.js';

/** The invoice as the payment clocks need it. */
export interface ClockInvoice {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  status: InvoiceStatus;
  issuedAt: Date | null;
  /** What the customer pays (the reminder says it). */
  total: number;
}

/** Time for the customer to pay (9.3): for notifications (10.x) to tell them. `n`: the 1st, 2nd or 3rd reminder of this round. */
export type PaymentReminderDue = DomainEvent<'PaymentReminderDue', { invoiceId: string; bookingId: string; orgId: string; customerId: string; amount: number; n: number }>;

/**
 * A payment still waits for the provider (9.3): `recipients` is who can confirm it, the Owner and
 * Admins for a proof, the member who did the job for cash. For notifications (10.x).
 */
export type PaymentConfirmReminderDue = DomainEvent<
  'PaymentConfirmReminderDue',
  { paymentId: string; invoiceId: string | null; bookingId: string; orgId: string; customerId: string; method: PaymentMethod; recipients: 'managers' | 'job_member'; n: number }
>;

/**
 * What the customer's reminders and the provider's "Customer didn't pay" count from: the invoice
 * being sent, or the last rejection (a fresh round, owner decided 2026-12-23) or Sernus voiding a payment (13.1). Null while the
 * clock is stopped: a payment waits or cash not received is with Sernus, or the invoice is a draft or paid.
 */
export const payClockStart = (invoice: Pick<ClockInvoice, 'status' | 'issuedAt'>, payments: readonly PaymentProps[]): Date | null => {
  if (invoice.status !== 'issued' || !invoice.issuedAt) return null;
  if (payments.some((p) => OPEN_PAYMENT.has(p.status))) return null;
  const rejections = payments.flatMap((p) => ((p.status === 'rejected' || p.status === 'voided') && p.decidedAt ? [p.decidedAt.getTime()] : []));
  return new Date(Math.max(invoice.issuedAt.getTime(), ...rejections));
};

/** A customer reminder job of the round that started at `from`: still due only while that round runs. */
export const customerReminderDue = (input: { invoice: ClockInvoice; payments: readonly PaymentProps[]; from: Date; n: number; now: Date }): PaymentReminderDue | null => {
  const start = payClockStart(input.invoice, input.payments);
  if (!start || start.getTime() !== input.from.getTime()) return null;
  const i = input.invoice;
  return { type: 'PaymentReminderDue', occurredAt: input.now, payload: { invoiceId: i.id, bookingId: i.bookingId, orgId: i.orgId, customerId: i.customerId, amount: i.total, n: input.n } };
};

/** A provider reminder job of a payment: still due only while it waits. */
export const providerReminderDue = (input: { payment: PaymentProps; n: number; now: Date }): PaymentConfirmReminderDue | null => {
  const p = input.payment;
  if (p.status !== 'pending') return null;
  return {
    type: 'PaymentConfirmReminderDue',
    occurredAt: input.now,
    payload: {
      paymentId: p.id,
      invoiceId: p.invoiceId,
      bookingId: p.bookingId,
      orgId: p.orgId,
      customerId: p.customerId,
      method: p.method,
      recipients: p.method === 'cash' ? 'job_member' : 'managers',
      n: input.n,
    },
  };
};
