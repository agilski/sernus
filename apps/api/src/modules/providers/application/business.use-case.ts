import { Inject, Injectable } from '@nestjs/common';
import type { ProviderBusiness, SetupChecklist } from '@sernus/contracts';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { assertCan, subjectOf, type MemberContext, type ProviderPolicy } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { setupChecklist } from '../domain/setup-checklist.js';
import { feedbackFrom } from '../domain/review-history.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { REVIEW_HISTORY, type ReviewHistory } from './ports/review-history.port.js';
import { SETUP_FACTS, type SetupFacts } from './ports/setup-facts.port.js';

type Member = MemberContext & { policy: ProviderPolicy };

const alreadyInTeam = () => new RuleViolationError('ALREADY_IN_TEAM', 'This account is already in a provider team');

/** The business as its member sees it; a suspension's reason only for the Owner and Admins (SA-03). */
export const businessView = (org: ProviderOrg, role: Member['role']): ProviderBusiness => ({
  id: org.id,
  name: org.name,
  status: org.status,
  categoryId: org.categoryId,
  role,
  suspension: org.suspension ? { reason: role === 'operator' ? null : org.suspension.reason, at: org.suspension.at.toISOString() } : null,
});
const view = businessView;

/**
 * A staff account in no team starts its business (OB-01): the provider app calls this right after
 * the Owner verifies their phone. Invited members join through their invite instead (roadmap 3.6).
 */
@Injectable()
export class StartBusinessUseCase {
  constructor(
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser): Promise<ProviderBusiness> {
    if (await this.memberships.findActive(user.userId)) throw alreadyInTeam();
    const { org, owner } = ProviderOrg.start({ orgId: newId(), memberId: newId(), userId: user.userId, now: this.clock.now() });
    if (!(await this.orgs.start(org, owner))) throw alreadyInTeam();
    return view(org, owner.role);
  }
}

@Injectable()
export class GetBusinessUseCase {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async execute(member: Member): Promise<ProviderBusiness> {
    const org = await this.orgs.get(member.orgId);
    if (!org) throw new NotFoundError('No such business');
    return view(org, member.role);
  }
}

/** The 9-step setup checklist (P07 Getting started), with Sernus's notes to act on: admins and the Owner. */
@Injectable()
export class GetSetupChecklistUseCase {
  constructor(
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(SETUP_FACTS) private readonly facts: SetupFacts,
    @Inject(REVIEW_HISTORY) private readonly reviews: ReviewHistory,
  ) {}

  async execute(member: Member): Promise<SetupChecklist> {
    assertCan(member.policy, 'read', subjectOf('GoLive', { orgId: member.orgId }));
    const org = await this.orgs.get(member.orgId);
    if (!org) throw new NotFoundError('No such business');
    const review = feedbackFrom(org.status, await this.reviews.history(org.id));
    return setupChecklist(await this.facts.of(org.id), org.status, review);
  }
}
