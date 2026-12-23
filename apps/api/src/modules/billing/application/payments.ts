import { Inject, Injectable } from '@nestjs/common';
import {
  customerDidntPayOpensAt,
  paymentProblemOpensAt,
  type CashNotReceivedRequest,
  type ConfirmPaymentRequest,
  type PaidJob,
  type PaymentMethod,
  type PaymentScreen,
  type RejectPaymentRequest,
  type SubmitPaymentRequest,
} from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import type { Invoice } from '../domain/invoice.js';
import { OPEN_PAYMENT, Payment } from '../domain/payment.js';
import { payClockStart } from '../domain/payment-timers.js';
import { DepositPaymentsUseCase } from './deposit-payments.js';
import {
  ADMIN_FEE_LEDGER,
  BILLING_JOBS,
  INVOICE_REPOSITORY,
  PAYMENT_DETAILS,
  PAYMENT_PROOFS,
  PAYMENT_REPOSITORY,
  type AdminFeeLedger,
  type BillingJobs,
  type InvoiceRepository,
  type PaymentDetails,
  type PaymentProofs,
  type PaymentRepository,
} from './ports/billing.ports.js';

const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Paying the final invoice (9.2), straight to the provider. The customer pays a submitted invoice
 * by transfer or QRIS (with proof) or, on standard bookings, cash; the Owner or an Admin confirms or
 * rejects a proof, and only the member who did the job confirms cash or reports it not received.
 * A confirmed payment marks the invoice paid, writes the admin fee entry and completes the booking in
 * one transaction. Before the invoice, a quote's deposit (12.3) is paid on the same routes
 * (DepositPaymentsUseCase).
 */
@Injectable()
export class PaymentsUseCase {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(PAYMENT_DETAILS) private readonly details: PaymentDetails,
    @Inject(PAYMENT_PROOFS) private readonly proofs: PaymentProofs,
    @Inject(ADMIN_FEE_LEDGER) private readonly fees: AdminFeeLedger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly deposit: DepositPaymentsUseCase,
  ) {}

  /** C03 Payment: once the invoice is submitted. */
  async forCustomer(user: AuthUser, bookingId: string): Promise<PaymentScreen> {
    const deposit = await this.depositOf(bookingId);
    if (deposit) return this.deposit.forCustomer(user, deposit);
    return this.screen(await this.ofCustomer(user, bookingId));
  }

  /** P01 5b, P02 5: the Owner, Admins and the member on the job. */
  async forTeam(member: MemberContext, bookingId: string): Promise<PaymentScreen> {
    const deposit = await this.depositOf(bookingId);
    if (deposit) return this.deposit.forTeam(member, deposit);
    return this.screen(await this.ofTeam(member, bookingId));
  }

  /** Submit proof (transfer, QRIS) or I paid in cash. The screen is read after the commit (media reads the proof outside the transaction). */
  async submit(user: AuthUser, bookingId: string, body: SubmitPaymentRequest): Promise<PaymentScreen> {
    const deposit = await this.depositOf(bookingId);
    if (deposit) return this.deposit.submit(user, deposit, body);
    const invoice = await this.uow.run(async () => {
      await this.invoices.lock(bookingId);
      const invoice = await this.ofCustomer(user, bookingId);
      const s = invoice.snapshot();
      const [open, offered] = await Promise.all([this.openOf(s.id), this.offered(invoice)]);
      const payment = Payment.submit({
        id: newId(),
        invoice: { id: s.id, bookingId: s.bookingId, orgId: s.orgId, customerId: s.customerId, status: s.status, total: invoice.balance() },
        offered,
        open,
        by: user.userId,
        method: body.method,
        proofMediaId: body.proofMediaId ?? null,
        now: this.clock.now(),
      });
      if (body.proofMediaId && !(await this.proofs.attach(body.proofMediaId, user.userId, payment.snapshot().id))) {
        throw new RuleViolationError('INVALID_PROOF', 'Upload the proof again: this file can’t be used');
      }
      if (!(await this.payments.create(payment))) throw new ConflictError('A payment was just submitted');
      return invoice;
    });
    return this.screen(invoice);
  }

  /** Confirm received (a proof) or Cash received: the invoice is paid and the booking completes. */
  async confirm(member: MemberContext, bookingId: string, body: ConfirmPaymentRequest): Promise<PaidJob> {
    const deposit = await this.depositOf(bookingId);
    if (deposit) return this.deposit.confirm(member, deposit, body);
    return this.uow.run(async () => {
      const invoice = await this.ofTeam(member, bookingId);
      const payment = await this.paymentOf(invoice, body.paymentId);
      const now = this.clock.now();
      payment.confirm({ by: member.userId, role: member.role, onTheJob: await this.jobs.onTheJob(member, bookingId), now });
      const via = payment.snapshot().method === 'cash' ? 'cash' : 'proof';
      const change = await this.jobs.complete(member, bookingId, via, async () => {
        const seen = invoice.snapshot().version;
        invoice.markPaid();
        if (!(await this.payments.save(payment)) || !(await this.invoices.update(invoice, seen))) throw changed();
        const s = invoice.snapshot();
        await this.fees.record({ bookingId: s.bookingId, invoiceId: s.id, orgId: s.orgId, ...invoice.adminFeeEntry(), completedAt: now });
      });
      return { ...change, payment: await this.screen(invoice) };
    });
  }

  /** Reject a proof with a reason; the customer pays again. */
  async reject(member: MemberContext, bookingId: string, body: RejectPaymentRequest): Promise<PaymentScreen> {
    const deposit = await this.depositOf(bookingId);
    if (deposit) return this.deposit.reject(member, deposit, body);
    return this.decide(member, bookingId, body.paymentId, (payment) =>
      payment.reject({ by: member.userId, role: member.role, reason: body.reason, note: body.note, now: this.clock.now() }),
    );
  }

  /** Not received (cash): a report to Sernus (13.1); the booking stays Finished. */
  async cashNotReceived(member: MemberContext, bookingId: string, body: CashNotReceivedRequest): Promise<PaymentScreen> {
    if (await this.depositOf(bookingId)) throw new NotFoundError('No such payment');
    return this.decide(member, bookingId, body.paymentId, async (payment) =>
      payment.cashNotReceived({ by: member.userId, onTheJob: await this.jobs.onTheJob(member, bookingId), reason: body.reason, note: body.note, now: this.clock.now() }),
    );
  }

  private decide(member: MemberContext, bookingId: string, paymentId: string, change: (payment: Payment) => void | Promise<void>): Promise<PaymentScreen> {
    return this.uow.run(async () => {
      const invoice = await this.ofTeam(member, bookingId);
      const payment = await this.paymentOf(invoice, paymentId);
      await change(payment);
      if (!(await this.payments.save(payment))) throw changed();
      return this.screen(invoice);
    });
  }

  private async screen(invoice: Invoice): Promise<PaymentScreen> {
    const s = invoice.snapshot();
    const [all, offered, details] = await Promise.all([this.payments.ofInvoice(s.id), this.offered(invoice), this.details.detailsOf(s.orgId)]);
    const list = all.map((p) => p.snapshot());
    const clock = payClockStart(s, list);
    const waiting = list.find((p) => p.status === 'pending');
    const links = await this.proofs.proofsOf(list.flatMap((p) => (p.proofMediaId ? [{ mediaId: p.proofMediaId, paymentId: p.id }] : [])));
    return {
      bookingId: s.bookingId,
      purpose: 'invoice',
      amount: invoice.balance(),
      methods: offered,
      bank: details.bank,
      qris: details.qris,
      canPay: s.status === 'issued' && !list.some((p) => OPEN_PAYMENT.has(p.status)),
      customerDidntPayOpensAt: clock ? customerDidntPayOpensAt(clock).toISOString() : null,
      paymentProblemOpensAt: waiting ? paymentProblemOpensAt(waiting.submittedAt).toISOString() : null,
      dueBy: null,
      payments: list.map((p) => ({
        id: p.id,
        method: p.method,
        amount: p.amount,
        status: p.status,
        proof: p.proofMediaId ? (links.get(p.proofMediaId) ?? null) : null,
        submittedAt: p.submittedAt.toISOString(),
        decidedAt: p.decidedAt?.toISOString() ?? null,
        rejection: p.rejection,
        cashNotReceived: p.cashNotReceived,
      })),
    };
  }

  /** Bank transfer to the main account, QRIS with the business's QR code, and cash on standard bookings. */
  private async offered(invoice: Invoice): Promise<PaymentMethod[]> {
    const s = invoice.snapshot();
    const details = await this.details.detailsOf(s.orgId);
    return [...(details.bank ? (['bank_transfer'] as const) : []), ...(details.qris ? (['qris'] as const) : []), ...(s.allowsCash ? (['cash'] as const) : [])];
  }

  /** A quote's deposit is what there is to pay until the final invoice is submitted. */
  private async depositOf(bookingId: string) {
    const invoice = await this.invoices.get(bookingId);
    if (invoice && invoice.snapshot().status !== 'draft') return null;
    return this.deposit.of(bookingId);
  }

  private async openOf(invoiceId: string) {
    return (await this.payments.ofInvoice(invoiceId)).map((p) => p.snapshot().status).find((status) => OPEN_PAYMENT.has(status)) ?? null;
  }

  private async paymentOf(invoice: Invoice, paymentId: string): Promise<Payment> {
    const payment = await this.payments.get(paymentId);
    if (!payment || payment.snapshot().invoiceId !== invoice.snapshot().id) throw new NotFoundError('No such payment');
    return payment;
  }

  /** The booking's customer, once the invoice is submitted. */
  private async ofCustomer(user: AuthUser, bookingId: string): Promise<Invoice> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().customerId !== user.userId || invoice.snapshot().status === 'draft') throw notFound();
    return invoice;
  }

  /** The Owner, Admins or the member on the job, once the invoice is submitted. */
  private async ofTeam(member: MemberContext, bookingId: string): Promise<Invoice> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().orgId !== member.orgId || invoice.snapshot().status === 'draft') throw notFound();
    if (!isManager(member) && !(await this.jobs.onTheJob(member, bookingId))) throw notFound();
    return invoice;
  }
}

const notFound = () => new NotFoundError('No invoice to pay for this booking');
const changed = () => new ConflictError('This payment was just updated');
