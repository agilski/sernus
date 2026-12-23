import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AdminPaymentMethod,
  AdminProviderReview,
  AdminProviderSummary,
  AdminProviderTab,
  ChangesRequest,
  ProviderOrgStatus,
  RejectRequest,
  ReopenRequest,
  SuspendRequest,
  SetupChecklist,
} from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { KEEP_OWNER_ID_MS, type ProviderOrg } from '../domain/provider-org.js';
import { setupChecklist } from '../domain/setup-checklist.js';
import { loadFor, profileView, saveOrConflict, type Member } from './business-editing.js';
import { ACCOUNT_NAMES, type AccountNames } from './ports/account-names.port.js';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { PROVIDER_MEDIA, type ProviderMedia } from './ports/provider-media.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { REVIEW_HISTORY, type ReviewHistory } from './ports/review-history.port.js';
import { SETUP_FACTS, type SetupFacts } from './ports/setup-facts.port.js';

/** The Sernus admin deciding (their account id). */
export interface Admin {
  userId: string;
}

/** The Owner presses Submit for review on Getting started (OB-06): Owner only. */
@Injectable()
export class SubmitForReviewUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(SETUP_FACTS) private readonly facts: SetupFacts,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member): Promise<SetupChecklist> {
    const org = await loadFor(this.orgs, member, 'submit', 'GoLive');
    const done = await this.facts.of(org.id);
    org.submit(done, { by: member.userId, now: this.clock.now() });
    await saveOrConflict(this.orgs, org);
    return setupChecklist(done, org.status);
  }
}

const TABS: Record<AdminProviderTab, readonly ProviderOrgStatus[] | null> = {
  to_review: ['in_review'],
  live: ['live'],
  suspended: ['suspended'],
  payment_review: null,
  all: null,
};
/** Paging comes with the full admin (roadmap 17). */
const LIST_LIMIT = 200;

/** S01 Providers: a tab of businesses. */
@Injectable()
export class ListProvidersUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(tab: AdminProviderTab): Promise<AdminProviderSummary[]> {
    const orgs = tab === 'payment_review' ? await this.orgs.withPendingPaymentMethods(LIST_LIMIT) : await this.orgs.list(TABS[tab], LIST_LIMIT);
    return orgs.map((org) => ({
      id: org.id,
      name: org.name,
      categoryId: org.categoryId,
      areaIds: org.areaIds,
      status: org.status,
      submittedAt: org.submittedAt?.toISOString() ?? null,
      pendingPaymentMethods: org.paymentMethods.filter((m) => m.review === 'pending').length,
    }));
  }
}

/** Sernus checks the holder's name; the account number isn't needed for that, so only its end shows. */
const adminPaymentMethods = (org: ProviderOrg): AdminPaymentMethod[] =>
  org.paymentMethods.map((m) =>
    m.kind === 'bank'
      ? { id: m.id, kind: 'bank', bank: m.bank, accountNumberLast4: m.accountNumber.slice(-4), accountHolder: m.accountHolder, isMain: m.isMain, review: m.review }
      : { ...m },
  );

/** S01 Provider Review / Detail. */
@Injectable()
export class GetProviderReviewUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(REVIEW_HISTORY) private readonly reviews: ReviewHistory,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
  ) {}

  async execute(orgId: string): Promise<AdminProviderReview> {
    const org = await this.orgs.get(orgId);
    if (!org) throw new NotFoundError('No such business');
    const [ownerUserId, services, history] = await Promise.all([this.orgs.ownerOf(orgId), this.catalog.listings(orgId), this.reviews.history(orgId)]);
    const { closedDates: _, ...profile } = profileView(org, []);
    const ownerName = ownerUserId ? ((await this.names.namesOf([ownerUserId])).get(ownerUserId) ?? null) : null;
    return {
      profile,
      ownerUserId,
      ownerName,
      services,
      paymentMethods: adminPaymentMethods(org),
      ownerId: org.ownerId ? { mediaId: org.ownerId.mediaId, uploadedAt: org.ownerId.uploadedAt.toISOString() } : null,
      submittedAt: org.submittedAt?.toISOString() ?? null,
      approvedAt: org.approvedAt?.toISOString() ?? null,
      history: history.map((r) => ({ action: r.action, actorId: r.actorId, reason: r.reason, note: r.note, steps: r.steps, at: r.at.toISOString() })),
    };
  }
}

/**
 * A Sernus decision: load, apply, save with its admin log entry in the same transaction. Two
 * admins deciding at once: the second gets a conflict (version guard), and nothing of theirs is kept.
 */
abstract class Decision<Input> {
  protected abstract readonly action: string;

  constructor(
    protected readonly orgs: ProviderOrgRepository,
    protected readonly clock: Clock,
    private readonly review: GetProviderReviewUseCase,
  ) {}

  protected abstract apply(org: ProviderOrg, input: Input, act: { by: string; now: Date }): void;
  protected details(_input: Input): AdminAuditRecord['details'] {
    return undefined;
  }

  async execute(admin: Admin, orgId: string, input: Input): Promise<AdminProviderReview> {
    const org = await this.orgs.get(orgId);
    if (!org) throw new NotFoundError('No such business');
    const now = this.clock.now();
    this.apply(org, input, { by: admin.userId, now });
    const details = this.details(input);
    const entry: AdminAuditRecord = { adminId: admin.userId, action: this.action, targetType: 'provider', targetId: orgId, ...(details ? { details } : {}), at: now };
    if (!(await this.orgs.save(org, [entry]))) throw new ConflictError('Someone else just decided on this business; reload it');
    return this.review.execute(orgId);
  }
}

@Injectable()
export class ApproveProviderUseCase extends Decision<void> {
  protected readonly action = 'provider.approved';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, _: void, act: { by: string; now: Date }) {
    org.approve(act);
  }
}

@Injectable()
export class RequestChangesUseCase extends Decision<ChangesRequest> {
  protected readonly action = 'provider.changes_requested';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, input: ChangesRequest, act: { by: string; now: Date }) {
    org.requestChanges(input, act);
  }

  /** Notes may name people: they stay in the review history, not the admin log. */
  protected override details(input: ChangesRequest) {
    return { flaggedSteps: input.steps.map((s) => s.step).join(',') };
  }
}

@Injectable()
export class RejectProviderUseCase extends Decision<RejectRequest> {
  protected readonly action = 'provider.rejected';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, input: RejectRequest, act: { by: string; now: Date }) {
    org.reject(input, act);
  }

  protected override details(input: RejectRequest) {
    return { reason: input.reason };
  }
}

/** Support reopens a rejected business. */
@Injectable()
export class ReopenProviderUseCase extends Decision<ReopenRequest> {
  protected readonly action = 'provider.reopened';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, input: ReopenRequest, act: { by: string; now: Date }) {
    org.reopen(input.note, act);
  }
}

/** Sernus suspends a live business (SA-02). The reason may name people: review history only, not the admin log. */
@Injectable()
export class SuspendProviderUseCase extends Decision<SuspendRequest> {
  protected readonly action = 'provider.suspended';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, input: SuspendRequest, act: { by: string; now: Date }) {
    org.suspend(input, act);
  }
}

/** Sernus reinstates a suspended business (SA-04). */
@Injectable()
export class ReinstateProviderUseCase extends Decision<void> {
  protected readonly action = 'provider.reinstated';

  constructor(@Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository, @Inject(CLOCK) clock: Clock, review: GetProviderReviewUseCase) {
    super(orgs, clock, review);
  }

  protected apply(org: ProviderOrg, _: void, act: { by: string; now: Date }) {
    org.reinstate(act);
  }
}

/**
 * Housekeeping (worker): the Owner's KTP is deleted 30 days after approval, its file first, then
 * its row. A file that fails to delete keeps the row, so the next run tries again (deleting a file
 * already gone is fine); one failure doesn't stop the others. A business saved by its team
 * meanwhile is picked up next run. Returns how many were deleted.
 */
@Injectable()
export class ForgetOwnerIdsUseCase {
  private readonly logger = new Logger(ForgetOwnerIdsUseCase.name);

  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(PROVIDER_MEDIA) private readonly media: ProviderMedia,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const now = this.clock.now();
    let deleted = 0;
    for (const orgId of await this.orgs.withOwnerIdApprovedBefore(new Date(now.getTime() - KEEP_OWNER_ID_MS))) {
      try {
        if (await this.forget(orgId, now)) deleted += 1;
      } catch (err) {
        this.logger.warn({ event: 'provider.owner_id_delete_failed', orgId, err }, 'Could not delete a KTP; tried again next run');
      }
    }
    return deleted;
  }

  private async forget(orgId: string, now: Date): Promise<boolean> {
    const org = await this.orgs.get(orgId);
    const mediaId = org?.forgetOwnerId(now);
    if (!org || !mediaId) return false;
    await this.media.deleteNow(mediaId);
    if (!(await this.orgs.save(org))) return false;
    this.logger.log({ event: 'provider.owner_id_deleted', orgId });
    return true;
  }
}
