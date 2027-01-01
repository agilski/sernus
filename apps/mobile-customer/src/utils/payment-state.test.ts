import { finishedActions, finishedPayment } from './payment-state';
import { aPayment, aPaymentScreen, anInvoice } from './test-bookings';

// The invoice was sent at 04:30 UTC; reminders follow 1, 2 and 3 hours later.
const SENT = Date.parse('2026-11-14T04:30:00.000Z');
const H = 3_600_000;

describe('finishedPayment: what a Finished booking shows about paying', () => {
  it('waits for the invoice while there is none, or only a draft', () => {
    expect(finishedPayment(null, null, SENT)).toEqual({ kind: 'waitingInvoice' });
    expect(finishedPayment(anInvoice({ status: 'draft', issuedAt: null }), null, SENT)).toEqual({ kind: 'waitingInvoice' });
  });

  it('is due once sent, counting the reminders already sent (1, 2 and 3 hours later)', () => {
    const invoice = anInvoice();
    expect(finishedPayment(invoice, aPaymentScreen(), SENT + H - 1)).toEqual({ kind: 'due', reminders: 0 });
    expect(finishedPayment(invoice, aPaymentScreen(), SENT + H)).toEqual({ kind: 'due', reminders: 1 });
    expect(finishedPayment(invoice, aPaymentScreen(), SENT + 2.5 * H)).toEqual({ kind: 'due', reminders: 2 });
    expect(finishedPayment(invoice, null, SENT + 9 * H)).toEqual({ kind: 'due', reminders: 3 });
  });

  it('a transfer or QRIS waiting: submitted, with the last time the provider was reminded (1 and 2 hours later)', () => {
    const payment = aPayment({ submittedAt: '2026-11-14T06:05:00.000Z' });
    const at = (ms: number) => finishedPayment(anInvoice(), aPaymentScreen({ payments: [payment] }), Date.parse(payment.submittedAt) + ms);
    expect(at(H - 1)).toEqual({ kind: 'submitted', payment, remindedAt: null });
    expect(at(H)).toEqual({ kind: 'submitted', payment, remindedAt: '2026-11-14T07:05:00.000Z' });
    expect(at(5 * H)).toEqual({ kind: 'submitted', payment, remindedAt: '2026-11-14T08:05:00.000Z' });
  });

  it('cash waiting for the one who did the job, and cash they reported as not received', () => {
    const cash = aPayment({ method: 'cash', proof: null });
    expect(finishedPayment(anInvoice(), aPaymentScreen({ payments: [cash] }), SENT)).toEqual({ kind: 'cashWaiting', payment: cash });
    const disputed = { ...cash, status: 'not_received' as const, cashNotReceived: { reason: 'none' as const, note: null } };
    expect(finishedPayment(anInvoice(), aPaymentScreen({ payments: [disputed] }), SENT)).toEqual({ kind: 'cashNotReceived', payment: disputed });
  });

  it('the newest payment rejected: its reason shows until a new one is sent; voided ones are skipped', () => {
    const rejected = aPayment({ status: 'rejected', decidedAt: '2026-11-14T07:00:00.000Z', rejection: { reason: 'amount_mismatch', note: 'Only Rp 200.000 arrived.' } });
    const voided = aPayment({ id: '0190a000-0000-7000-8000-0000000000f9', status: 'voided' });
    expect(finishedPayment(anInvoice(), aPaymentScreen({ payments: [voided, rejected] }), SENT)).toEqual({ kind: 'rejected', payment: rejected });
    const again = aPayment({ id: '0190a000-0000-7000-8000-0000000000f8', submittedAt: '2026-11-14T07:30:00.000Z' });
    expect(finishedPayment(anInvoice(), aPaymentScreen({ payments: [again, rejected] }), SENT)).toMatchObject({ kind: 'submitted', payment: again });
  });
});

describe('finishedActions', () => {
  const payment = aPayment();
  it('Pay while due; only Chat while a payment waits; Chat and Upload new proof after a rejection; View report after cash not received; nothing before the invoice', () => {
    expect(finishedActions(null)).toEqual([]);
    expect(finishedActions({ kind: 'waitingInvoice' })).toEqual([]);
    expect(finishedActions({ kind: 'due', reminders: 0 })).toEqual(['pay']);
    expect(finishedActions({ kind: 'submitted', payment, remindedAt: null })).toEqual(['chatProvider']);
    expect(finishedActions({ kind: 'cashWaiting', payment })).toEqual(['chatProvider']);
    expect(finishedActions({ kind: 'rejected', payment })).toEqual(['chatProvider', 'uploadProof']);
    expect(finishedActions({ kind: 'cashNotReceived', payment })).toEqual(['viewReport']);
  });
});
