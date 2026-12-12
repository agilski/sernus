import type { ProviderMemberRole, ProviderMemberStatus } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';

/** Someone joined the team by invite (chat, notifications and schedules react). */
export type MemberJoined = DomainEvent<'MemberJoined', { orgId: string; memberId: string; userId: string; role: ProviderMemberRole }>;
/** Access ended at once; their open jobs move to a replacement (roadmap 6.4). */
export type MemberRemoved = DomainEvent<'MemberRemoved', { orgId: string; memberId: string; userId: string; by: string }>;

/** One line of a member's activity log (`member_activity`, append-only); account events for now. */
export interface ActivityRecord {
  orgId: string;
  memberId: string;
  kind: 'joined' | 'role_changed' | 'removed';
  /** Who did it: the inviter for joined. */
  actorId: string | null;
  role: ProviderMemberRole | null;
  previousRole: ProviderMemberRole | null;
  at: Date;
}

export interface TeamMemberProps {
  id: string;
  orgId: string;
  userId: string;
  role: ProviderMemberRole;
  status: ProviderMemberStatus;
  joinedAt: Date;
  removedAt: Date | null;
  /** The Takes jobs switch for the Owner and Admins (on for the Owner at start); Operators always take jobs. */
  takesJobs: boolean;
}

/** Operators always take jobs; the Owner and Admins only with the switch on (scheduling counts these members). */
export const takesJobs = (m: { role: ProviderMemberRole; takesJobs: boolean }) => m.role === 'operator' || m.takesJobs;

const rule = (code: string, message: string) => new RuleViolationError(code, message);

/**
 * A member of a provider team. Who may act on whom by role is the provider policy's (an Admin
 * manages Operators only, the Owner any role); the rules here hold whoever acts: the one Owner
 * stays, and nobody removes themselves or changes their own role.
 */
export class Member extends AggregateRoot {
  #activity: ActivityRecord[] = [];

  private constructor(private props: TeamMemberProps) {
    super();
  }

  /** A new member, joining by an invite (`Invite.accept`). */
  static join(props: Omit<TeamMemberProps, 'status' | 'removedAt' | 'takesJobs'>, invitedBy: string): Member {
    const member = new Member({ ...props, status: 'active', removedAt: null, takesJobs: false });
    const { id: memberId, orgId, userId, role, joinedAt } = props;
    member.raise({ type: 'MemberJoined', occurredAt: joinedAt, payload: { orgId, memberId, userId, role } } satisfies MemberJoined);
    member.log('joined', invitedBy, joinedAt, role, null);
    return member;
  }

  static restore(props: TeamMemberProps): Member {
    return new Member({ ...props });
  }

  snapshot(): TeamMemberProps {
    return { ...this.props };
  }

  get id() { return this.props.id; }
  get userId() { return this.props.userId; }
  get role() { return this.props.role; }
  /** Whether customers can book this member's time: Operators always, the Owner and Admins by their switch. */
  get takesJobs() { return takesJobs(this.props); }

  /** The activity lines since the last pull; the repository saves them with the change. */
  pullActivity(): ActivityRecord[] {
    const lines = this.#activity;
    this.#activity = [];
    return lines;
  }

  /** Access ends at once (the membership lookup only sees active members). */
  remove(act: { by: string; now: Date }): void {
    this.assertChangeableBy(act.by);
    const { id: memberId, orgId, userId } = this.props;
    this.props.removedAt = act.now;
    this.raise({ type: 'MemberRemoved', occurredAt: act.now, payload: { orgId, memberId, userId, by: act.by } } satisfies MemberRemoved);
    this.log('removed', act.by, act.now, this.props.role, null);
  }

  /** Returns false when it already has that role (nothing to save). */
  changeRole(to: Exclude<ProviderMemberRole, 'owner'>, act: { by: string; now: Date }): boolean {
    this.assertChangeableBy(act.by);
    if (this.props.role === to) return false;
    const previous = this.props.role;
    this.props.role = to;
    this.log('role_changed', act.by, act.now, to, previous);
    return true;
  }

  /** The Owner's or an Admin's Takes jobs switch; returns false when unchanged. Who may flip it is the use case's. */
  setTakesJobs(on: boolean): boolean {
    if (this.props.removedAt) throw new NotFoundError('No such member');
    if (this.props.role === 'operator') throw rule('OPERATORS_TAKE_JOBS', 'Operators always take jobs');
    if (this.props.takesJobs === on) return false;
    this.props.takesJobs = on;
    return true;
  }

  private assertChangeableBy(actorUserId: string): void {
    if (this.props.removedAt) throw new NotFoundError('No such member');
    if (this.props.role === 'owner') throw rule('OWNER_STAYS', 'The Owner stays with the business');
    if (this.props.userId === actorUserId) throw rule('NOT_YOURSELF', 'Ask the Owner to change your own membership');
  }

  private log(kind: ActivityRecord['kind'], actorId: string | null, at: Date, role: ProviderMemberRole | null, previousRole: ProviderMemberRole | null): void {
    this.#activity.push({ orgId: this.props.orgId, memberId: this.props.id, kind, actorId, role, previousRole, at });
  }
}
