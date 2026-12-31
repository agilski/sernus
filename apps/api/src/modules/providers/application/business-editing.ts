import type { ClosedDate, ProviderPaymentMethod, ProviderProfile } from '@sernus/contracts';
import { assertCan, subjectOf, type MemberContext, type ProviderPolicy, type SubjectActions, type SubjectFacts } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import type { ProviderOrg } from '../domain/provider-org.js';
import type { ProviderOrgRepository } from './ports/provider-org.repository.js';

export type Member = MemberContext & { policy: ProviderPolicy };

type OrgSubject = { [N in keyof SubjectFacts]: SubjectFacts[N] extends { orgId: string } ? (keyof SubjectFacts[N] extends 'orgId' ? N : never) : never }[keyof SubjectFacts];

/** Loads the member's business after checking their role may `action` it. */
export const loadFor = async <N extends OrgSubject>(
  orgs: ProviderOrgRepository,
  member: Member,
  action: SubjectActions[N],
  subject: N,
): Promise<ProviderOrg> => {
  assertCan(member.policy, action, subjectOf(subject, { orgId: member.orgId } as SubjectFacts[N]));
  const org = await orgs.get(member.orgId);
  if (!org) throw new NotFoundError('No such business');
  return org;
};

/** Saves unless another member saved the business since it was loaded. */
export const saveOrConflict = async (orgs: ProviderOrgRepository, org: ProviderOrg): Promise<void> => {
  if (!(await orgs.save(org))) throw new ConflictError('The business was just changed by someone else; reload and try again');
};

export { localDate } from '../../../shared/domain/zoned-time.js';

export const profileView = (org: ProviderOrg, closedDates: ClosedDate[]): ProviderProfile => ({
  id: org.id,
  status: org.status,
  name: org.name,
  details: org.details,
  yearsExperience: org.yearsExperience,
  specialties: org.specialties,
  categoryId: org.categoryId,
  suggestedCategory: org.suggestedCategory,
  suggestionDeclined: org.suggestionDeclined && { reason: org.suggestionDeclined.reason, at: org.suggestionDeclined.at.toISOString() },
  categoryLocked: org.categoryLocked,
  location: org.location,
  areaIds: org.areaIds,
  photos: org.photos,
  workingHours: org.workingHours,
  workingHoursSaved: org.workingHoursSavedAt !== null,
  closedDates,
  links: org.links,
  timeZone: org.timeZone,
});

export const paymentMethodsView = (org: ProviderOrg): ProviderPaymentMethod[] => org.paymentMethods.map((m) => ({ ...m }));
