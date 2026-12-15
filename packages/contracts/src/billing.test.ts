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

  it('an edit sends the version seen and the whole new list of lines; sending sends the version seen', () => {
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

  it('the invoice shows its lines, the fee row, the revision and the earlier revisions', () => {
    const lines = [{ description: 'AC cleaning', qty: 2, unitPrice: 100_000, amount: 200_000 }];
    const invoice = {
      bookingId: ID,
      status: 'issued',
      version: 3,
      revision: 2,
      lines,
      subtotal: 200_000,
      adminFee: 5_000,
      adminFeeWaived: true,
      adminFeeCharged: 0,
      total: 200_000,
      issuedAt: AT,
      updatedAt: AT,
      updatedByProvider: true,
      earlier: [{ revision: 1, issuedAt: AT, lines, subtotal: 200_000, total: 200_000 }],
    };
    expect(InvoiceView.parse(invoice)).toEqual(invoice);
    // A draft (before Send invoice): revision 0, never issued.
    const draft = { ...invoice, status: 'draft', version: 0, revision: 0, issuedAt: null, updatedByProvider: false, earlier: [] };
    expect(InvoiceView.parse(draft)).toEqual(draft);
    expect(() => InvoiceView.parse({ ...invoice, status: 'sent' })).toThrow();
    expect(FinishedJob.parse({ id: ID, status: 'finished', version: 5, operatorMemberId: ID, invoice })).toMatchObject({ status: 'finished' });
  });

  it('finishing a job is a line in the member’s activity log', () => {
    expect(MemberActivityKind.options).toContain('finished');
  });
});
