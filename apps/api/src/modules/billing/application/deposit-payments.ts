import { Inject, Injectable } from '@nestjs/common';
import type { ConfirmPaymentRequest, PaidJob, PaymentMethod, PaymentScreen, RejectPaymentRequest, SubmitPaymentRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Payment } from '../domain/payment.js';
import {
  BILLING_DEPOSITS,
  PAYMENT_DETAILS,
  PAYMENT_PROOFS,
  PAYMENT_REPOSITORY,
  type BillingDeposits,
  type DepositFacts,
  type PaymentDetails,
  type PaymentProofs,
  type PaymentRepository,
} from './ports/billing.ports.js';

const isManager = (member: MemberContext) => member.role === 'owner' || member.role === 'admin';

/**
 * Paying a quote's deposit (12.3), straight to the provider by transfer or QRIS with proof. The
 * booking keeps the deadline and moves (Deposit due → Booked on confirm); billing keeps the payment.
 * Only the Owner and Admins see and decide it (no one is on the job yet). Reached through
 * PaymentsUseCase while the booking has no submitted invoice.
 */
@Injectable()
export class DepositPaymentsUseCase {
  constructor(
    @Inject(BILLING_DEPOSITS) private readonly deposits: BillingDeposits,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(PAYMENT_DETAILS) private readonly details: PaymentDetails,
    @Inject(PAYMENT_PROOFS) private readonly proofs: PaymentProofs,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The booking's deposit, if it has one. */
  of(bookingId: string): Promise<DepositFacts | null> {
    return this.deposits.of(bookingId);
  }

  async forCustomer(user: AuthUser, deposit: DepositFacts): Promise<PaymentScreen> {
    if (deposit.customerId !== user.userId) throw notFound();
    return this.screen(deposit);
  }

  async forTeam(member: MemberContext, deposit: DepositFacts): Promise<PaymentScreen> {
    mustManage(member, deposit);
    return this.screen(deposit);
  }

  /** A proof: the booking checks the deadline first, then the payment is written in the same transaction. */
  async submit(user: AuthUser, deposit: DepositFacts, body: SubmitPaymentRequest): Promise<PaymentScreen> {
    if (deposit.customerId !== user.userId) throw notFound();
    await this.uow.run(() =>
      this.deposits.proofSubmitted(user.userId, deposit.bookingId, async () => {
        const [all, offered] = await Promise.all([this.payments.ofDeposit(deposit.bookingId), this.offered(deposit.orgId)]);
        const payment = Payment.submitDeposit({
          id: newId(),
          deposit,
          offered,
          open: all.some((p) => p.snapshot().status === 'pending') ? 'pending' : null,
          by: user.userId,
          method: body.method,
          proofMediaId: body.proofMediaId ?? null,
          now: this.clock.now(),
        });
        if (!(await this.proofs.attach(body.proofMediaId!, user.userId, payment.snapshot().id))) {
          throw new RuleViolationError('INVALID_PROOF', 'Upload the proof again: this file can’t be used');
        }
        if (!(await this.payments.create(payment))) throw new ConflictError('A payment was just submitted');
      }),
    );
    return this.screen(await this.fresh(deposit.bookingId));
  }

  /** Confirm received: the deposit is paid and the booking Booked. */
  async confirm(member: MemberContext, deposit: DepositFacts, body: ConfirmPaymentRequest): Promise<PaidJob> {
    mustManage(member, deposit);
    const change = await this.uow.run(async () => {
      const payment = await this.paymentOf(deposit, body.paymentId);
      payment.confirm({ by: member.userId, role: member.role, onTheJob: false, now: this.clock.now() });
      return this.deposits.confirmed(member, deposit.bookingId, async () => {
        if (!(await this.payments.save(payment))) throw changed();
      });
    });
    return { ...change, payment: await this.screen(await this.fresh(deposit.bookingId)) };
  }

  /** Reject with a reason: due again with a fresh deadline, or cancelled when no time is left. */
  async reject(member: MemberContext, deposit: DepositFacts, body: RejectPaymentRequest): Promise<PaymentScreen> {
    mustManage(member, deposit);
    await this.uow.run(async () => {
      const payment = await this.paymentOf(deposit, body.paymentId);
      payment.reject({ by: member.userId, role: member.role, reason: body.reason, note: body.note, now: this.clock.now() });
      await this.deposits.rejected(member, deposit.bookingId, async () => {
        if (!(await this.payments.save(payment))) throw changed();
      });
    });
    return this.screen(await this.fresh(deposit.bookingId));
  }

  private async screen(deposit: DepositFacts): Promise<PaymentScreen> {
    const [all, offered, details] = await Promise.all([this.payments.ofDeposit(deposit.bookingId), this.offered(deposit.orgId), this.details.detailsOf(deposit.orgId)]);
    const list = all.map((p) => p.snapshot());
    const links = await this.proofs.proofsOf(list.flatMap((p) => (p.proofMediaId ? [{ mediaId: p.proofMediaId, paymentId: p.id }] : [])));
    return {
      bookingId: deposit.bookingId,
      purpose: 'deposit',
      amount: deposit.amount,
      methods: offered,
      bank: details.bank,
      qris: details.qris,
      // A waiting proof pauses the deadline (dueBy null), so it also closes paying again.
      canPay: deposit.dueBy !== null,
      customerDidntPayOpensAt: null,
      paymentProblemOpensAt: null,
      dueBy: deposit.dueBy?.toISOString() ?? null,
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

  /** Bank transfer and QRIS, as the business has set them up; a deposit is never cash. */
  private async offered(orgId: string): Promise<PaymentMethod[]> {
    const details = await this.details.detailsOf(orgId);
    return [...(details.bank ? (['bank_transfer'] as const) : []), ...(details.qris ? (['qris'] as const) : [])];
  }

  private async fresh(bookingId: string): Promise<DepositFacts> {
    const deposit = await this.deposits.of(bookingId);
    if (!deposit) throw notFound();
    return deposit;
  }

  private async paymentOf(deposit: DepositFacts, paymentId: string): Promise<Payment> {
    const payment = await this.payments.get(paymentId);
    const s = payment?.snapshot();
    if (!payment || s!.purpose !== 'deposit' || s!.bookingId !== deposit.bookingId) throw new NotFoundError('No such payment');
    return payment;
  }
}

const mustManage = (member: MemberContext, deposit: DepositFacts) => {
  if (deposit.orgId !== member.orgId || !isManager(member)) throw notFound();
};
const notFound = () => new NotFoundError('No deposit to pay for this booking');
const changed = () => new ConflictError('This payment was just updated');
