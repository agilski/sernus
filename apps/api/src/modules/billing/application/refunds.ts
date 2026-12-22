import { Inject, Injectable } from '@nestjs/common';
import { refundReminderTimes, REFUND_REMINDER_DAYS, type CancelledWithRefund, type CancelWithRefundRequest, type RecordRefundRequest, type RefundView } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Refund } from '../domain/refund.js';
import {
  BILLING_DEPOSITS,
  PAYMENT_TIMER_QUEUE,
  REFUND_PROOFS,
  REFUND_REPOSITORY,
  type BillingDeposits,
  type PaymentTimerQueue,
  type RefundProofs,
  type RefundRepository,
} from './ports/billing.ports.js';

const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Cancelling a quote after its deposit and the refund (12.5). The cancel is booking's rule; billing
 * opens the refund in the same transaction. The Owner or an Admin uploads the transfer proof, which
 * finishes it. The customer and the Owner and Admins read it (the PIC lost the job with the cancel).
 */
@Injectable()
export class RefundsUseCase {
  constructor(
    @Inject(BILLING_DEPOSITS) private readonly deposits: BillingDeposits,
    @Inject(REFUND_REPOSITORY) private readonly refunds: RefundRepository,
    @Inject(REFUND_PROOFS) private readonly proofs: RefundProofs,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async cancel(member: MemberContext, bookingId: string, body: CancelWithRefundRequest): Promise<CancelledWithRefund> {
    let refund: Refund | null = null;
    const change = await this.uow.run(() =>
      this.deposits.cancelWithRefund(member, bookingId, body, async (r) => {
        refund = Refund.open({ id: newId(), bookingId: r.bookingId, orgId: r.orgId, customerId: r.customerId, deposit: r.deposit, amount: r.amount, askedBy: r.askedBy, reason: r.reason, by: r.by, now: r.now });
        await this.refunds.create(refund);
      }),
    );
    return { ...change, refund: await this.view(refund!) };
  }

  async forCustomer(user: AuthUser, bookingId: string): Promise<RefundView> {
    const refund = await this.refunds.ofBooking(bookingId);
    if (!refund || refund.snapshot().customerId !== user.userId) throw notFound();
    return this.view(refund);
  }

  async forTeam(member: MemberContext, bookingId: string): Promise<RefundView> {
    return this.view(await this.ofBusiness(member, bookingId));
  }

  /** The transfer proof (the uploader's own `payment_proof`): refunded. The screen is read after the commit. */
  async record(member: MemberContext, bookingId: string, body: RecordRefundRequest): Promise<RefundView> {
    const refund = await this.uow.run(async () => {
      const refund = await this.ofBusiness(member, bookingId);
      refund.record({ by: member.userId, role: member.role, proofMediaId: body.proofMediaId, now: this.clock.now() });
      if (!(await this.proofs.attach(body.proofMediaId, member.userId, refund.snapshot().id))) {
        throw new RuleViolationError('INVALID_PROOF', 'Upload the proof again: this file can’t be used');
      }
      if (!(await this.refunds.save(refund))) throw new ConflictError('This refund was just recorded');
      return refund;
    });
    return this.view(refund);
  }

  /** The Owner or an Admin of the booking's business. */
  private async ofBusiness(member: MemberContext, bookingId: string): Promise<Refund> {
    const refund = await this.refunds.ofBooking(bookingId);
    if (!refund || refund.snapshot().orgId !== member.orgId || !isManager(member)) throw notFound();
    return refund;
  }

  private async view(refund: Refund): Promise<RefundView> {
    const s = refund.snapshot();
    return {
      bookingId: s.bookingId,
      status: s.status,
      amount: s.amount,
      deposit: s.deposit,
      askedBy: s.askedBy,
      reason: s.reason,
      cancelledAt: s.cancelledAt.toISOString(),
      dueBy: s.status === 'due' ? s.dueBy!.toISOString() : null,
      proof: s.proofMediaId ? await this.proofs.proofOf(s.proofMediaId, s.id) : null,
      refundedAt: s.refundedAt?.toISOString() ?? null,
    };
  }
}

/** Refund reminders (12.5): scheduled when one is due, removed once recorded; each re-checks when it runs. */
@Injectable()
export class RefundTimersUseCase {
  constructor(@Inject(PAYMENT_TIMER_QUEUE) private readonly queue: PaymentTimerQueue) {}

  async refundDue(input: { refundId: string }, cancelledAt: Date): Promise<void> {
    for (const [i, at] of refundReminderTimes(cancelledAt).entries()) await this.queue.add({ kind: 'refund-reminder', refundId: input.refundId, n: i + 1 }, at);
  }

  async refundRecorded(input: { refundId: string }): Promise<void> {
    for (const n of REFUND_REMINDER_DAYS.map((_, i) => i + 1)) await this.queue.remove({ kind: 'refund-reminder', refundId: input.refundId, n });
  }
}

const notFound = () => new NotFoundError('No refund for this booking');
