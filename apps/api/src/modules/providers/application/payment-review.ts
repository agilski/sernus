import { Inject, Injectable, Logger } from '@nestjs/common';
import { PAYMENT_REJECTION_KEEP_DAYS, type AdminProviderReview, type RejectPaymentMethodRequest, type RejectedPaymentMethod } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import type { ProviderOrg } from '../domain/provider-org.js';
import { loadFor, type Member } from './business-editing.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { GetProviderReviewUseCase, type Admin } from './review.use-case.js';

const KEEP_MS = PAYMENT_REJECTION_KEEP_DAYS * 24 * 60 * 60 * 1000;

/**
 * Sernus's re-review of a payment method a live business added (13.3, GAP-23). Each decision is
 * saved with its admin log entry (ids and codes only; the note stays in the rejection record) under
 * the business's version: a stale copy loses with a conflict and nothing is kept.
 */
abstract class PaymentDecision {
  constructor(
    protected readonly orgs: ProviderOrgRepository,
    protected readonly clock: Clock,
    private readonly review: GetProviderReviewUseCase,
  ) {}

  protected async decide(
    admin: Admin,
    orgId: string,
    action: 'provider.payment_method_approved' | 'provider.payment_method_rejected',
    apply: (org: ProviderOrg, act: { by: string; now: Date }) => AdminAuditRecord['details'],
  ) {
    const org = await this.orgs.get(orgId);
    if (!org) throw new NotFoundError('No such business');
    const now = this.clock.now();
    const details = apply(org, { by: admin.userId, now });
    const entry: AdminAuditRecord = { adminId: admin.userId, action, targetType: 'provider', targetId: orgId, details, at: now };
    if (!(await this.orgs.save(org, [entry]))) throw new ConflictError('The business changed meanwhile; reload it');
  }

  protected view(orgId: string): Promise<AdminProviderReview> {
    return this.review.execute(orgId);
  }
}

/** Sernus approves it: customers can pay into it now (a bank account becomes main if none is). */
@Injectable()
export class ApprovePaymentMethodUseCase extends PaymentDecision {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  async execute(admin: Admin, orgId: string, methodId: string): Promise<AdminProviderReview> {
    await this.decide(admin, orgId, 'provider.payment_method_approved', (org, act) => {
      const kind = org.paymentMethods.find((m) => m.id === methodId)?.kind;
      org.approvePaymentMethod(methodId, act);
      return { methodId, kind: kind! };
    });
    return this.view(orgId);
  }
}

/** Sernus turns it down: it is removed (a QRIS image deleted after saving); the team sees why for 30 days. */
@Injectable()
export class RejectPaymentMethodUseCase extends PaymentDecision {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CLOCK) clock: Clock,
    review: GetProviderReviewUseCase,
  ) {
    super(orgs, clock, review);
  }

  async execute(admin: Admin, orgId: string, methodId: string, { reason, note }: RejectPaymentMethodRequest): Promise<AdminProviderReview> {
    let image: string | null = null;
    await this.decide(admin, orgId, 'provider.payment_method_rejected', (org, act) => {
      const kind = org.paymentMethods.find((m) => m.id === methodId)?.kind;
      image = org.rejectPaymentMethod(methodId, { rejectionId: newId(), reason, note }, act);
      return { methodId, kind: kind!, reason };
    });
    if (image) await this.media.remove([image]);
    return this.view(orgId);
  }
}

/** Payment methods → Recently rejected: whoever sees the payment methods sees these, newest first. */
@Injectable()
export class RecentPaymentRejectionsUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member): Promise<RejectedPaymentMethod[]> {
    const org = await loadFor(this.orgs, member, 'read', 'PaymentMethods');
    const since = new Date(this.clock.now().getTime() - KEEP_MS);
    return (await this.orgs.paymentRejectionsSince(org.id, since)).map((r) => ({
      id: r.id,
      kind: r.kind,
      bank: r.bank,
      accountNumberLast4: r.accountNumberLast4,
      reason: r.reason,
      note: r.note,
      at: r.at.toISOString(),
    }));
  }
}

/** Housekeeping (worker): rejections go 30 days after Sernus's decision. Returns how many. */
@Injectable()
export class ForgetPaymentRejectionsUseCase {
  private readonly logger = new Logger(ForgetPaymentRejectionsUseCase.name);

  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const deleted = await this.orgs.deletePaymentRejectionsBefore(new Date(this.clock.now().getTime() - KEEP_MS));
    if (deleted > 0) this.logger.log({ event: 'provider.payment_rejections_deleted', count: deleted });
    return deleted;
  }
}
