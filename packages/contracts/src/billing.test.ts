import { describe, expect, it } from 'vitest';
import {
  EditInvoiceRequest,
  FinishJobRequest,
  SendInvoiceRequest,
  FinishedJob,
  INVOICE_LINES_MAX,
  INVOICE_LINE_PRICE_MAX,
  INVOICE_LINE_QTY_MAX,
  InvoiceLineInput,
  InvoiceView,
  invoiceTotals,
  CashNotReceivedReason,
  CashNotReceivedRequest,
  PAYMENT_NOTE_MAX,
  PaymentRejectReason,
  PaymentScreen,
  PaymentStatus,
  PaymentView,
  RejectPaymentRequest,
  SubmitPaymentRequest,
  customerDidntPayOpensAt,
  customerPayReminderTimes,
  paymentProblemOpensAt,
  providerConfirmReminderTimes,
} from './billing.js';
import { MemberActivityKind } from './team.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const AT = '2026-12-22T03:00:00.000Z';

describe('final invoice (9.1)', () => {
  it('a line is a trimmed description, a quantity from 1 to 999 and a whole-Rupiah unit price', () => {
    expect(InvoiceLineInput.parse({ description: '  Freon refill ', qty: 2, unitPrice: 150_000 })).toEqual({ description: 'Freon refill', qty: 2, unitPrice: 150_000 });
    expect(INVOICE_LINE_QTY_MAX).toBe(999);
    expect(INVOICE_LINE_PRICE_MAX).toBe(100_000_000);
    expect(() => InvoiceLineInput.parse({ description: '   ', qty: 1, unitPrice: 1 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x'.repeat(121), qty: 1, unitPrice: 1 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x', qty: 0, unitPrice: 1 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x', qty: 1000, unitPrice: 1 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x', qty: 1, unitPrice: 1.5 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x', qty: 1, unitPrice: -1 })).toThrow();
    expect(() => InvoiceLineInput.parse({ description: 'x', qty: 1, unitPrice: 100_000_001 })).toThrow();
    expect(InvoiceLineInput.parse({ description: 'Free check-up', qty: 1, unitPrice: 0 }).unitPrice).toBe(0);
  });

  it('finishing sends the version seen; lines are optional (the booked service when left out), 1 to 20', () => {
    expect(FinishJobRequest.parse({ version: 4 })).toEqual({ version: 4 });
    const line = { description: 'AC cleaning', qty: 1, unitPrice: 100_000 };
    expect(FinishJobRequest.parse({ version: 4, lines: [line] })).toEqual({ version: 4, lines: [line] });
    expect(INVOICE_LINES_MAX).toBe(20);
    expect(() => FinishJobRequest.parse({ version: 4, lines: [] })).toThrow();
    expect(() => FinishJobRequest.parse({ version: 4, lines: Array.from({ length: 21 }, () => line) })).toThrow();
    expect(() => FinishJobRequest.parse({})).toThrow();
  });

  it('a draft edit sends the version seen and the whole new list of lines; Submit sends the version seen', () => {
    const line = { description: 'AC cleaning', qty: 2, unitPrice: 100_000 };
    expect(EditInvoiceRequest.parse({ version: 0, lines: [line] })).toEqual({ version: 0, lines: [line] });
    expect(() => EditInvoiceRequest.parse({ version: -1, lines: [line] })).toThrow();
    expect(() => EditInvoiceRequest.parse({ version: 1, lines: [] })).toThrow();
    expect(SendInvoiceRequest.parse({ version: 2 })).toEqual({ version: 2 });
    expect(() => SendInvoiceRequest.parse({})).toThrow();
  });

  it('totals: Subtotal, then the admin fee (Rp 0 charged while waived), then Total', () => {
    const lines = [
      { qty: 2, unitPrice: 100_000 },
      { qty: 1, unitPrice: 50_000 },
    ];
    expect(invoiceTotals(lines, { amount: 5_000, waived: true })).toEqual({ subtotal: 250_000, adminFeeCharged: 0, total: 250_000 });
    expect(invoiceTotals(lines, { amount: 5_000, waived: false })).toEqual({ subtotal: 250_000, adminFeeCharged: 5_000, total: 255_000 });
  });

  it('the invoice shows its lines, the fee row and Total; a draft was never sent', () => {
    const lines = [{ description: 'AC cleaning', qty: 2, unitPrice: 100_000, amount: 200_000 }];
    const invoice = {
      bookingId: ID,
      status: 'issued',
      version: 3,
      lines,
      subtotal: 200_000,
      adminFee: 5_000,
      adminFeeWaived: true,
      adminFeeCharged: 0,
      total: 200_000,
      deposit: 0,
      balance: 200_000,
      issuedAt: AT,
      updatedAt: AT,
      warranties: [{ title: '1-year freon warranty', covered: 'Freon leaks', length: { value: 1, unit: 'years' }, serviceTitle: 'AC cleaning', endsOn: '2027-12-14' }],
    };
    expect(InvoiceView.parse(invoice)).toEqual(invoice);
    const draft = { ...invoice, status: 'draft', version: 0, issuedAt: null, warranties: [] };
    expect(InvoiceView.parse(draft)).toEqual(draft);
    expect(() => InvoiceView.parse({ ...invoice, status: 'sent' })).toThrow();
    expect(FinishedJob.parse({ id: ID, status: 'finished', version: 5, operatorMemberId: ID, invoice: draft })).toMatchObject({ status: 'finished' });
  });

  it('finishing a job is a line in the member’s activity log', () => {
    expect(MemberActivityKind.options).toContain('finished');
  });
});

describe('payments (9.2)', () => {
  it('a proof payment names its method and the uploaded proof; cash has none', () => {
    expect(SubmitPaymentRequest.parse({ method: 'bank_transfer', proofMediaId: ID })).toEqual({ method: 'bank_transfer', proofMediaId: ID });
    expect(SubmitPaymentRequest.parse({ method: 'cash' })).toEqual({ method: 'cash' });
    expect(() => SubmitPaymentRequest.parse({ method: 'card' })).toThrow();
  });

  it('a rejection needs one of the design reasons; the note is optional, trimmed and at most 200 characters', () => {
    expect(PaymentRejectReason.options).toEqual(['amount_mismatch', 'unreadable', 'not_received', 'other']);
    expect(RejectPaymentRequest.parse({ paymentId: ID, reason: 'amount_mismatch', note: '  Only Rp 200.000 came in ' })).toEqual({ paymentId: ID, reason: 'amount_mismatch', note: 'Only Rp 200.000 came in' });
    expect(RejectPaymentRequest.parse({ paymentId: ID, reason: 'unreadable', note: '   ' })).toEqual({ paymentId: ID, reason: 'unreadable', note: null });
    expect(RejectPaymentRequest.parse({ paymentId: ID, reason: 'other' })).toEqual({ paymentId: ID, reason: 'other', note: null });
    expect(() => RejectPaymentRequest.parse({ paymentId: ID })).toThrow();
    expect(() => RejectPaymentRequest.parse({ paymentId: ID, reason: 'other', note: 'x'.repeat(PAYMENT_NOTE_MAX + 1) })).toThrow();
  });

  it('cash not received: none, less or something else, with an optional note', () => {
    expect(CashNotReceivedReason.options).toEqual(['none', 'less', 'other']);
    expect(CashNotReceivedRequest.parse({ paymentId: ID, reason: 'less', note: 'Got Rp 200.000' })).toEqual({ paymentId: ID, reason: 'less', note: 'Got Rp 200.000' });
    expect(() => CashNotReceivedRequest.parse({ paymentId: ID, reason: 'amount_mismatch' })).toThrow();
  });

  it('the payment screen: amount, the methods offered, where to pay and the payments so far', () => {
    const payment = {
      id: ID,
      method: 'bank_transfer',
      amount: 250_000,
      status: 'rejected',
      proof: { id: ID, status: 'ready', url: 'https://x/p.jpg', thumbnailUrl: null, urlExpiresAt: AT },
      submittedAt: AT,
      decidedAt: AT,
      rejection: { reason: 'amount_mismatch', note: 'Only Rp 200.000' },
      cashNotReceived: null,
    };
    expect(PaymentView.parse(payment)).toEqual(payment);
    const screen = {
      bookingId: ID,
      purpose: 'invoice',
      amount: 250_000,
      methods: ['bank_transfer', 'qris', 'cash'],
      bank: { bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya' },
      qris: { url: 'https://x/q.png', urlExpiresAt: AT },
      canPay: true,
      customerDidntPayOpensAt: null,
      paymentProblemOpensAt: AT,
      dueBy: null,
      payments: [payment],
    };
    expect(PaymentScreen.parse(screen)).toEqual(screen);
    const deposit = { ...screen, purpose: 'deposit', methods: ['bank_transfer'], dueBy: AT };
    expect(PaymentScreen.parse(deposit)).toEqual(deposit);
    expect(PaymentScreen.safeParse({ ...screen, purpose: 'fee' }).success).toBe(false);
    expect(PaymentStatus.options).toEqual(['pending', 'confirmed', 'rejected', 'not_received', 'voided']);
  });
});

describe('stuck payments (9.3)', () => {
  const T = new Date('2026-12-22T03:00:00.000Z');
  const h = (n: number) => new Date(T.getTime() + n * 3_600_000);

  it('the customer is reminded 1, 2 and 3 hours after the invoice is sent (or a rejection); Customer didn’t pay opens at 5 hours', () => {
    expect(customerPayReminderTimes(T)).toEqual([h(1), h(2), h(3)]);
    expect(customerDidntPayOpensAt(T)).toEqual(h(5));
  });

  it('the provider is reminded 1 and 2 hours after a payment is submitted; Report a payment problem opens at 3 hours', () => {
    expect(providerConfirmReminderTimes(T)).toEqual([h(1), h(2)]);
    expect(paymentProblemOpensAt(T)).toEqual(h(3));
  });
});
