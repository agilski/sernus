import { Inject, Injectable } from '@nestjs/common';
import { invoiceTotals, type EditInvoiceRequest, type FinishedJob, type FinishJobRequest, type InvoiceView, type SendInvoiceRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { localDate } from '../../../shared/domain/zoned-time.js';
import { Invoice, type CoveredWarranty, type InvoiceLineData } from '../domain/invoice.js';
import {
  ADMIN_FEE_LEDGER,
  BILLING_JOBS,
  BILLING_WARRANTIES,
  INVOICE_REPOSITORY,
  PROVIDER_TIME_ZONES,
  type AdminFeeLedger,
  type BillingJobs,
  type BillingWarranties,
  type InvoiceRepository,
  type ProviderTimeZones,
} from './ports/billing.ports.js';

const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Finish (9.1): On progress → Finished and the draft final invoice, in one transaction. The lines
 * are the booked services unless the Owner or an Admin writes them (extras agreed on site). The
 * draft keeps the booked services and the day it finished on the business's calendar: warranties
 * run from that day (11.2).
 */
@Injectable()
export class FinishAndInvoiceUseCase {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(PROVIDER_TIME_ZONES) private readonly zones: ProviderTimeZones,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async execute(member: MemberContext, bookingId: string, body: FinishJobRequest): Promise<FinishedJob> {
    if (body.lines && !isManager(member)) throw new ForbiddenError('Only the Owner or an Admin writes the invoice lines');
    const timeZone = await this.zones.timeZoneOf(member.orgId);
    return this.uow.run(async () => {
      let invoice: Invoice | null = null;
      const change = await this.jobs.finish(member, bookingId, body.version, async (job) => {
        // A quote job (12.5) starts from its accepted quote's lines; a standard job from the booked services, one line each.
        const lines = body.lines ?? job.quoteLines ?? job.services.map((l) => ({ description: l.title, qty: l.quantity, unitPrice: l.unitPrice }));
        const booked = job.services.length > 0 ? { services: job.services.map((l) => ({ listingId: l.listingId, title: l.title })), finishedOn: localDate(job.now, timeZone) } : null;
        invoice = Invoice.draft({ id: newId(), bookingId: job.bookingId, orgId: job.orgId, customerId: job.customerId, lines, adminFee: job.adminFee, allowsCash: job.type === 'standard', booked, deposit: job.depositPaid, by: job.by, now: job.now });
        await this.invoices.create(invoice);
      });
      return { ...change, invoice: viewOf(invoice!) };
    });
  }
}

/** Reading the invoice (the team; the customer once submitted), editing the draft and submitting it (the Owner or an Admin). */
@Injectable()
export class InvoicesUseCase {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(BILLING_WARRANTIES) private readonly warranties: BillingWarranties,
    @Inject(ADMIN_FEE_LEDGER) private readonly fees: AdminFeeLedger,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The Owner, Admins, or the member on the job. */
  async forTeam(member: MemberContext, bookingId: string): Promise<InvoiceView> {
    const invoice = await this.ofBusiness(member, bookingId);
    if (!isManager(member) && !(await this.jobs.onTheJob(member, bookingId))) throw notFound();
    return viewOf(invoice);
  }

  /** The booking's customer, once it is submitted (a draft is the team's). */
  async forCustomer(user: AuthUser, bookingId: string): Promise<InvoiceView> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().customerId !== user.userId || invoice.snapshot().status === 'draft') throw notFound();
    return viewOf(invoice);
  }

  /** The draft's lines; the same lines change nothing. A submitted invoice is locked (INVOICE_LOCKED). */
  edit(member: MemberContext, bookingId: string, body: EditInvoiceRequest): Promise<InvoiceView> {
    return this.uow.run(async () => {
      const invoice = await this.ofBusiness(member, bookingId);
      const changed = invoice.edit({ lines: body.lines, by: member.userId, role: member.role, seenVersion: body.version, now: this.clock.now() });
      if (changed) await this.save(invoice, body.version);
      return viewOf(invoice);
    });
  }

  /**
   * Submit (Send invoice): the draft goes to the customer, locked for good, with a copy of the
   * warranties covering each booked service. A quote's invoice equal to its deposit (12.5) leaves
   * nothing to pay: it is paid and the booking completes in the same transaction.
   */
  send(member: MemberContext, bookingId: string, body: SendInvoiceRequest): Promise<InvoiceView> {
    return this.uow.run(async () => {
      const invoice = await this.ofBusiness(member, bookingId);
      const warranties: CoveredWarranty[] = [];
      for (const service of invoice.snapshot().booked?.services ?? []) {
        for (const terms of await this.warranties.forService(member.orgId, service.listingId)) warranties.push({ ...terms, serviceTitle: service.title });
      }
      const now = this.clock.now();
      invoice.send({ by: member.userId, role: member.role, seenVersion: body.version, now, warranties });
      await this.save(invoice, body.version);
      if (invoice.balance() === 0) {
        await this.jobs.complete(member, bookingId, 'proof', async () => {
          const seen = invoice.snapshot().version;
          invoice.markPaid();
          if (!(await this.invoices.update(invoice, seen))) throw new ConflictError('This invoice was just updated');
          const s = invoice.snapshot();
          await this.fees.record({ bookingId: s.bookingId, invoiceId: s.id, orgId: s.orgId, ...invoice.adminFeeEntry(), completedAt: now });
        });
      }
      return viewOf(invoice);
    });
  }

  private async save(invoice: Invoice, seenVersion: number): Promise<void> {
    if (!(await this.invoices.save(invoice, seenVersion))) throw new ConflictError('This invoice was just updated');
  }

  private async ofBusiness(member: MemberContext, bookingId: string): Promise<Invoice> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().orgId !== member.orgId) throw notFound();
    return invoice;
  }
}

const notFound = () => new NotFoundError('No invoice for this booking');

const linesOf = (lines: readonly InvoiceLineData[]) => lines.map((l) => ({ description: l.description, qty: l.qty, unitPrice: l.unitPrice, amount: l.qty * l.unitPrice }));

const viewOf = (invoice: Invoice): InvoiceView => {
  const s = invoice.snapshot();
  const totals = invoiceTotals(s.lines, s.adminFee);
  return {
    bookingId: s.bookingId,
    status: s.status,
    version: s.version,
    lines: linesOf(s.lines),
    subtotal: totals.subtotal,
    adminFee: s.adminFee.amount,
    adminFeeWaived: s.adminFee.waived,
    adminFeeCharged: totals.adminFeeCharged,
    total: totals.total,
    deposit: s.deposit,
    balance: invoice.balance(),
    issuedAt: s.issuedAt?.toISOString() ?? null,
    updatedAt: s.updatedAt.toISOString(),
    warranties: s.warranties,
  };
};
