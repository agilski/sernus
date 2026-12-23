import { Inject, Injectable } from '@nestjs/common';
import { customerDidntPayOpensAt, paymentProblemOpensAt, type InvoiceStatus, type PaymentMethod, type PaymentStatus } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';
import type { Invoice } from '../domain/invoice.js';
import { OPEN_PAYMENT } from '../domain/payment.js';
import { payClockStart } from '../domain/payment-timers.js';
import {
  ADMIN_FEE_LEDGER,
  BILLING_JOBS,
  INVOICE_REPOSITORY,
  PAYMENT_REPOSITORY,
  type AdminFeeLedger,
  type BillingJobs,
  type InvoiceRepository,
  type PaymentRepository,
} from './ports/billing.ports.js';

/** A booking's invoice and payments as Sernus sees them on a report. */
export interface PaymentFacts {
  invoiceStatus: InvoiceStatus;
  amountDue: number;
  payments: { id: string; method: PaymentMethod; status: PaymentStatus; amount: number; submittedAt: Date; decidedAt: Date | null }[];
  canReopenInvoice: boolean;
  /** When the provider's "Customer didn't pay" opens; null while the clock is stopped. */
  customerDidntPayOpensAt: Date | null;
  /** When the customer's "Report a payment problem" opens; null when no payment waits. */
  paymentProblemOpensAt: Date | null;
}

/**
 * What Sernus can do to a booking's invoice and payments from a report (13.1, exported for support).
 * Each runs in the caller's unit of work (nested runs join it), so the report's change commits with it.
 */
@Injectable()
export class BillingSupport {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(ADMIN_FEE_LEDGER) private readonly fees: AdminFeeLedger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Null before the job finished (no invoice). */
  async facts(bookingId: string): Promise<PaymentFacts | null> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice) return null;
    const s = invoice.snapshot();
    const list = (await this.payments.ofInvoice(s.id)).map((p) => p.snapshot());
    const clock = payClockStart(s, list);
    const waiting = list.find((p) => p.status === 'pending');
    return {
      invoiceStatus: s.status,
      amountDue: invoice.balance(),
      payments: list.map((p) => ({ id: p.id, method: p.method, status: p.status, amount: p.amount, submittedAt: p.submittedAt, decidedAt: p.decidedAt })),
      canReopenInvoice: s.status === 'issued' && !s.reopenedAt && list.length === 0,
      customerDidntPayOpensAt: clock ? customerDidntPayOpensAt(clock) : null,
      paymentProblemOpensAt: waiting ? paymentProblemOpensAt(waiting.submittedAt) : null,
    };
  }

  /**
   * The customer pays again by transfer or QRIS: the open payment (if any) is voided and cash stops.
   * `paymentId` is the open payment Sernus looked at (null: none); another one now is a conflict.
   */
  askToPay(bookingId: string, adminId: string, paymentId: string | null): Promise<void> {
    return this.uow.run(async () => {
      await this.invoices.lock(bookingId);
      const invoice = await this.due(bookingId);
      const now = this.clock.now();
      const open = await this.openPayment(invoice, paymentId);
      if (open) {
        open.voidBySernus({ by: adminId, now });
        if (!(await this.payments.save(open))) throw changed();
      }
      const seen = invoice.snapshot().version;
      if (invoice.stopCash() && !(await this.invoices.update(invoice, seen))) throw changed();
    });
  }

  /** The open payment was received after all: confirmed, the invoice paid, the admin fee written, the booking completed. */
  markReceived(bookingId: string, adminId: string, paymentId: string | null): Promise<void> {
    return this.uow.run(async () => {
      await this.invoices.lock(bookingId);
      const invoice = await this.due(bookingId);
      const payment = await this.openPayment(invoice, paymentId);
      if (!payment) throw new RuleViolationError('NO_OPEN_PAYMENT', 'No payment waits or was reported as not received');
      const now = this.clock.now();
      payment.confirmBySernus({ by: adminId, now });
      await this.jobs.completeBySernus(bookingId, async () => {
        const seen = invoice.snapshot().version;
        invoice.markPaid();
        if (!(await this.payments.save(payment)) || !(await this.invoices.update(invoice, seen))) throw changed();
        const s = invoice.snapshot();
        await this.fees.record({ bookingId: s.bookingId, invoiceId: s.id, orgId: s.orgId, ...invoice.adminFeeEntry(), completedAt: now });
      });
    });
  }

  /** A wrong final invoice back to a draft (once, before any payment); the customer is told (InvoiceReopened). */
  reopenInvoice(bookingId: string): Promise<void> {
    return this.uow.run(async () => {
      await this.invoices.lock(bookingId);
      const invoice = await this.invoices.get(bookingId);
      if (!invoice) throw new RuleViolationError('INVOICE_NOT_REOPENABLE', 'No invoice was sent for this booking');
      const anyPayment = (await this.payments.ofInvoice(invoice.snapshot().id)).length > 0;
      const seen = invoice.snapshot().version;
      invoice.reopen({ anyPayment, now: this.clock.now() });
      if (!(await this.invoices.reopen(invoice, seen))) throw changed();
    });
  }

  private async due(bookingId: string): Promise<Invoice> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().status !== 'issued') throw new RuleViolationError('INVOICE_NOT_DUE', 'This invoice isn’t waiting for a payment');
    return invoice;
  }

  /** The open payment, which must be the one Sernus looked at (`seenId`, null: none). */
  private async openPayment(invoice: Invoice, seenId: string | null) {
    const open = (await this.payments.ofInvoice(invoice.snapshot().id)).find((p) => OPEN_PAYMENT.has(p.snapshot().status)) ?? null;
    if ((open?.snapshot().id ?? null) !== seenId) throw new ConflictError('The payment changed since you looked: check it again');
    return open;
  }
}

const changed = () => new ConflictError('This payment was just updated');
