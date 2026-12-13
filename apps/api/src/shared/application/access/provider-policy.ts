import { AbilityBuilder, createMongoAbility, subject, type ForcedSubject, type MongoAbility } from '@casl/ability';
import type { PaymentMethod, ProviderMemberRole } from '@sernus/contracts';
import { ForbiddenError } from '../../domain/errors.js';

/**
 * What a provider staff member may do: the role capability table in docs/product.md
 * (Owner = Admin ∪ Operator), with CASL. Rules only look at the facts below, which each module
 * passes when it checks one record (`assertCan(member.policy, 'confirm', subjectOf('Booking', {...}))`).
 * Every rule is limited to the member's own org, on top of every query filtering by `org_id`.
 */

/** Who is acting: from the membership, never from the request (roadmap 1.3). */
export interface MemberContext {
  userId: string;
  orgId: string;
  role: ProviderMemberRole;
}

/** The facts each subject's rules need, nothing more. */
export interface SubjectFacts {
  Booking: { orgId: string };
  /** A standard job's operator or a quote job's person in charge (PIC). */
  Job: { orgId: string; assigneeId: string | null };
  Invoice: { orgId: string };
  /** `operatorId`: who did the job (only that person confirms cash). */
  Payment: { orgId: string; method: PaymentMethod; operatorId: string | null };
  Quote: { orgId: string };
  /** The customer's thread with the provider; `operatorIds` are the operators of its open jobs. */
  Conversation: { orgId: string; operatorIds: string[] };
  /** A member, or the role an invite is for. */
  TeamMember: { orgId: string; role: ProviderMemberRole };
  AdminFeeStatement: { orgId: string };
  /** Photos, about, service area, gallery, links, services, working hours. */
  BusinessSettings: { orgId: string };
  /** Bank accounts and QRIS customers pay to: only the owner edits them. */
  PaymentMethods: { orgId: string };
  /** Team size, member since, verification: set by Sernus. */
  BusinessDetails: { orgId: string };
  /** The setup checklist and Submit for review. */
  GoLive: { orgId: string };
  /** The Owner's KTP (setup step 5): only the owner, and only Sernus ever sees the photo. */
  OwnerId: { orgId: string };
}

export interface SubjectActions {
  Booking: 'read' | 'confirm' | 'decline' | 'assign' | 'cancel' | 'reschedule';
  Job: 'read' | 'start_trip' | 'share_location' | 'start' | 'add_evidence' | 'finish';
  Invoice: 'update' | 'send';
  Payment: 'confirm' | 'reject';
  Quote: 'read' | 'create' | 'send' | 'revise' | 'decline' | 'assign_pic' | 'upload_refund_proof';
  Conversation: 'chat';
  TeamMember: 'read' | 'invite' | 'remove' | 'change_role';
  AdminFeeStatement: 'read' | 'upload_proof';
  BusinessSettings: 'read' | 'update';
  PaymentMethods: 'read' | 'update';
  BusinessDetails: 'read' | 'update';
  GoLive: 'read' | 'submit';
  OwnerId: 'read' | 'update';
}

type Name = keyof SubjectFacts;
type Tagged<N extends Name> = SubjectFacts[N] & ForcedSubject<N>;
type Abilities = { [N in Name]: [SubjectActions[N], N | Tagged<N>] }[Name];
type AnyAction = SubjectActions[Name];

export type ProviderPolicy = MongoAbility<Abilities>;

/** A record to check, tagged with its subject name. */
export const subjectOf = <N extends Name>(name: N, facts: SubjectFacts[N]): Tagged<N> => subject(name, { ...facts }) as Tagged<N>;

export const policyFor = ({ userId, orgId, role }: MemberContext): ProviderPolicy => {
  const { can, build } = new AbilityBuilder<ProviderPolicy>(createMongoAbility);
  const org = { orgId };
  const dispatches = role === 'admin' || role === 'owner';
  const takesJobs = role === 'operator' || role === 'owner';

  // Everyone in the team
  can('read', 'BusinessSettings', org);
  can('read', 'PaymentMethods', org);
  can('read', 'BusinessDetails', org);

  if (takesJobs) {
    // Own jobs only, standard or quote (as PIC); an owner only when assigned to themselves.
    can(['read', 'start_trip', 'share_location', 'start', 'add_evidence', 'finish'], 'Job', { ...org, assigneeId: userId });
    can('confirm', 'Payment', { ...org, method: 'cash', operatorId: userId });
  }
  if (role === 'operator') {
    can('chat', 'Conversation', { ...org, operatorIds: { $all: [userId] } });
  }

  if (dispatches) {
    can(['read', 'confirm', 'decline', 'assign', 'cancel', 'reschedule'], 'Booking', org);
    can(['update', 'send'], 'Invoice', org);
    // Cash is confirmed by whoever did the job, never by the dispatcher.
    can(['confirm', 'reject'], 'Payment', { ...org, method: { $in: ['bank_transfer', 'qris'] } });
    can(['read', 'create', 'send', 'revise', 'decline', 'assign_pic', 'upload_refund_proof'], 'Quote', org);
    can('chat', 'Conversation', org);
    can('read', 'TeamMember', org);
    can(['read', 'upload_proof'], 'AdminFeeStatement', org);
    can('update', 'BusinessSettings', org);
    can('read', 'GoLive', org);
  }

  if (role === 'admin') {
    // An admin adds and removes operators only; only an owner changes roles or touches an admin.
    can(['invite', 'remove'], 'TeamMember', { ...org, role: 'operator' });
  }
  if (role === 'owner') {
    can(['invite', 'remove', 'change_role'], 'TeamMember', org);
    // Where customers send money: owner only (decided 2026-12-10).
    can('update', 'PaymentMethods', org);
    // The owner presses Submit for review (product.md → Provider onboarding).
    can('submit', 'GoLive', org);
    can(['read', 'update'], 'OwnerId', org);
  }

  return build();
};

/** Throws 403 FORBIDDEN unless the policy allows `action` on the record. */
export const assertCan = <N extends Name>(policy: ProviderPolicy, action: SubjectActions[N], record: Tagged<N>): void => {
  if (!policy.can(action as AnyAction, record as never)) {
    throw new ForbiddenError(`Your role can't ${action.replaceAll('_', ' ')} this ${record.__caslSubjectType__}`);
  }
};
