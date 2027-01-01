import { customerPayReminderTimes, providerConfirmReminderTimes, type InvoiceView, type PaymentScreen, type PaymentView } from '@sernus/contracts';

/**
 * What a Finished booking shows about paying (C03 5 … 5i): waiting for the invoice, due (with the
 * reminders already sent), a transfer or QRIS waiting for the provider (with when they were last
 * reminded), the newest one rejected, or cash waiting for / reported as not received by the doer.
 */
export type FinishedPayment =
  | { kind: 'waitingInvoice' }
  | { kind: 'due'; reminders: number }
  | { kind: 'submitted'; payment: PaymentView; remindedAt: string | null }
  | { kind: 'rejected'; payment: PaymentView }
  | { kind: 'cashWaiting'; payment: PaymentView }
  | { kind: 'cashNotReceived'; payment: PaymentView };

const lastPassed = (times: readonly Date[], now: number) => times.filter((t) => t.getTime() <= now).at(-1) ?? null;

/** `screen` may still be loading (null): the invoice alone then says it is due. The server still decides what can be paid. */
export function finishedPayment(invoice: InvoiceView | null, screen: PaymentScreen | null, now: number): FinishedPayment {
  if (!invoice || invoice.status === 'draft' || !invoice.issuedAt) return { kind: 'waitingInvoice' };
  const latest = screen?.payments.find((p) => p.status !== 'voided');
  if (latest?.status === 'pending') {
    if (latest.method === 'cash') return { kind: 'cashWaiting', payment: latest };
    const reminded = lastPassed(providerConfirmReminderTimes(new Date(latest.submittedAt)), now);
    return { kind: 'submitted', payment: latest, remindedAt: reminded ? reminded.toISOString() : null };
  }
  if (latest?.status === 'not_received') return { kind: 'cashNotReceived', payment: latest };
  if (latest?.status === 'rejected') return { kind: 'rejected', payment: latest };
  const sent = customerPayReminderTimes(new Date(invoice.issuedAt)).filter((t) => t.getTime() <= now);
  return { kind: 'due', reminders: sent.length };
}

/** The Finished footer's buttons per payment state (main action on the right, 19 Dec 2026); none before the invoice. */
export type FinishedAction = 'pay' | 'chatProvider' | 'uploadProof' | 'viewReport';

export function finishedActions(pay: FinishedPayment | null): FinishedAction[] {
  switch (pay?.kind) {
    case 'due':
      return ['pay'];
    case 'submitted':
    case 'cashWaiting':
      return ['chatProvider'];
    case 'rejected':
      return ['chatProvider', 'uploadProof'];
    case 'cashNotReceived':
      return ['viewReport'];
    default:
      return [];
  }
}
