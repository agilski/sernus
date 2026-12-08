import { z } from 'zod';
import { Id, Rupiah } from './common.js';

/** Cash is for standard bookings only; quote deposits and balances are transfer or QRIS. */
export const PaymentMethod = z.enum(['bank_transfer', 'qris', 'cash']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

export const InvoiceStatus = z.enum(['draft', 'issued', 'paid']);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const InvoiceLine = z.object({
  description: z.string().min(1),
  qty: z.number().int().positive(),
  unitPrice: Rupiah,
});

export const IssueInvoiceRequest = z.object({
  lines: z.array(InvoiceLine).min(1),
});

export const RecordPaymentRequest = z.object({
  method: PaymentMethod,
  amount: Rupiah,
  proofMediaId: Id.optional(),
});
