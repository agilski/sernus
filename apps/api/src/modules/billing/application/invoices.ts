import { Inject, Injectable } from '@nestjs/common';
import { invoiceTotals, type EditInvoiceRequest, type FinishedJob, type FinishJobRequest, type InvoiceView, type SendInvoiceRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Invoice, type InvoiceLineData } from '../domain/invoice.js';
import { BILLING_JOBS, INVOICE_REPOSITORY, type BillingJobs, type InvoiceRepository, type StoredRevision } from './ports/billing.ports.js';

const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Finish (9.1): On progress → Finished and the draft final invoice, in one transaction. The lines
 * are the booked service unless the Owner or an Admin writes them (extras agreed on site).
 */
@Injectable()
export class FinishAndInvoiceUseCase {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async execute(member: MemberContext, bookingId: string, body: FinishJobRequest): Promise<FinishedJob> {
    if (body.lines && !isManager(member)) throw new ForbiddenError('Only the Owner or an Admin writes the invoice lines');
    return this.uow.run(async () => {
      let invoice: Invoice | null = null;
      const change = await this.jobs.finish(member, bookingId, body.version, async (job) => {
        const lines = body.lines ?? [{ description: job.serviceTitle, qty: job.quantity, unitPrice: job.unitPrice }];
        invoice = Invoice.draft({ id: newId(), bookingId: job.bookingId, orgId: job.orgId, customerId: job.customerId, lines, adminFee: job.adminFee, by: job.by, now: job.now });
        await this.invoices.create(invoice);
      });
      return { ...change, invoice: await viewOf(this.invoices, invoice!) };
    });
  }
}

/** Reading the invoice (the team; the customer once sent), editing and sending it (the Owner or an Admin, before payment). */
@Injectable()
export class InvoicesUseCase {
  constructor(
    @Inject(BILLING_JOBS) private readonly jobs: BillingJobs,
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The Owner, Admins, or the member on the job. */
  async forTeam(member: MemberContext, bookingId: string): Promise<InvoiceView> {
    const invoice = await this.ofBusiness(member, bookingId);
    if (!isManager(member) && !(await this.jobs.onTheJob(member, bookingId))) throw notFound();
    return viewOf(this.invoices, invoice);
  }

  /** The booking's customer, once it is sent (a draft is the team's). */
  async forCustomer(user: AuthUser, bookingId: string): Promise<InvoiceView> {
    const invoice = await this.invoices.get(bookingId);
    if (!invoice || invoice.snapshot().customerId !== user.userId || invoice.snapshot().status === 'draft') throw notFound();
    return viewOf(this.invoices, invoice);
  }

  /** The draft changes in place; a sent invoice gets a new revision ("Invoice updated by provider"). The same lines change nothing. */
  edit(member: MemberContext, bookingId: string, body: EditInvoiceRequest): Promise<InvoiceView> {
    return this.uow.run(async () => {
      const invoice = await this.ofBusiness(member, bookingId);
      const changed = invoice.edit({ lines: body.lines, by: member.userId, role: member.role, seenVersion: body.version, now: this.clock.now() });
      if (changed) await this.save(invoice, body.version);
      return viewOf(this.invoices, invoice);
    });
  }

  /** Send invoice: the draft goes to the customer as revision 1. */
  send(member: MemberContext, bookingId: string, body: SendInvoiceRequest): Promise<InvoiceView> {
    return this.uow.run(async () => {
      const invoice = await this.ofBusiness(member, bookingId);
      invoice.send({ by: member.userId, role: member.role, seenVersion: body.version, now: this.clock.now() });
      await this.save(invoice, body.version);
      return viewOf(this.invoices, invoice);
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

const viewOf = async (invoices: InvoiceRepository, invoice: Invoice): Promise<InvoiceView> => {
  const s = invoice.snapshot();
  const totals = invoiceTotals(s.lines, s.adminFee);
  const earlier = (await invoices.revisions(s.id)).filter((r: StoredRevision) => r.revision < s.revision);
  return {
    bookingId: s.bookingId,
    status: s.status,
    version: s.version,
    revision: s.revision,
    lines: linesOf(s.lines),
    subtotal: totals.subtotal,
    adminFee: s.adminFee.amount,
    adminFeeWaived: s.adminFee.waived,
    adminFeeCharged: totals.adminFeeCharged,
    total: totals.total,
    issuedAt: s.issuedAt?.toISOString() ?? null,
    updatedAt: s.updatedAt.toISOString(),
    updatedByProvider: s.revision > 1,
    earlier: earlier.map((r) => ({ revision: r.revision, issuedAt: r.issuedAt.toISOString(), lines: linesOf(r.lines), subtotal: r.subtotal, total: r.total })),
  };
};
