import { Inject, Injectable } from '@nestjs/common';
import type { AdminCategorySuggestion, AdminDeclineSuggestionRequest, AdminMergeSuggestionRequest } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import type { ProviderOrg } from '../domain/provider-org.js';
import { CATALOG, type CatalogPort } from './ports/catalog.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import type { Admin } from './review.use-case.js';

const LIST_MAX = 200;

/**
 * "Other" suggestions in S01 Categories (13.3): businesses in Other with the category they typed.
 * Sernus merges one into a listed category (to add a new one, it creates the category first) or
 * declines it with a reason code; the Owner and Admins are told. Each decision is saved with its
 * admin log entry (no suggestion text) under the business's version.
 */
@Injectable()
export class CategorySuggestionsUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CATALOG) private readonly catalog: CatalogPort,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<AdminCategorySuggestion[]> {
    return (await this.orgs.withCategorySuggestions(LIST_MAX)).map((o) => ({
      orgId: o.id,
      businessName: o.name,
      status: o.status,
      suggestion: o.suggestedCategory!,
      createdAt: o.createdAt.toISOString(),
    }));
  }

  async merge(admin: Admin, orgId: string, { suggestion, categoryId }: AdminMergeSuggestionRequest): Promise<void> {
    const category = await this.catalog.category(categoryId);
    if (!category) throw new RuleViolationError('CATEGORY_UNKNOWN', 'No such category');
    await this.decide(admin, orgId, 'provider.category_suggestion_merged', { categoryId }, (org, act) => org.mergeSuggestion({ seen: suggestion, category }, act));
  }

  async decline(admin: Admin, orgId: string, { suggestion, reason }: AdminDeclineSuggestionRequest): Promise<void> {
    await this.decide(admin, orgId, 'provider.category_suggestion_declined', { reason }, (org, act) => org.declineSuggestion({ seen: suggestion, reason }, act));
  }

  private async decide(
    admin: Admin,
    orgId: string,
    action: string,
    details: AdminAuditRecord['details'],
    apply: (org: ProviderOrg, act: { by: string; now: Date }) => void,
  ): Promise<void> {
    const org = await this.orgs.get(orgId);
    if (!org) throw new NotFoundError('No such business');
    const now = this.clock.now();
    apply(org, { by: admin.userId, now });
    const entry: AdminAuditRecord = { adminId: admin.userId, action, targetType: 'provider', targetId: orgId, details, at: now };
    if (!(await this.orgs.save(org, [entry]))) throw new ConflictError('The business changed meanwhile; reload it');
  }
}
