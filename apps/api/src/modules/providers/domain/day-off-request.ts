import { DAYS_OFF_AHEAD_DAYS, type DayOffStatus, type ProviderMemberRole } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { addDays } from '../../../shared/domain/zoned-time.js';

/** A team member as these rules see them. */
export interface Person {
  memberId: string;
  userId: string;
  role: ProviderMemberRole;
}

type Facts = { orgId: string; requestId: string; memberId: string; dates: string[] };
/** An Operator's or Admin's own request is waiting (Needs action for whoever may approve it). */
export type DayOffRequested = DomainEvent<'DayOffRequested', Facts & { requestedBy: string }>;
/** Days off now apply: approved, or set directly (the member is on leave those days). */
export type DaysOffSet = DomainEvent<'DaysOffSet', Facts & { by: string }>;
export type DayOffDeclined = DomainEvent<'DayOffDeclined', Facts & { by: string }>;
/** A pending request withdrawn, or an approved one's upcoming days removed. */
export type DaysOffCancelled = DomainEvent<'DaysOffCancelled', Facts & { by: string }>;

export interface DayOffDate {
  date: string;
  cancelledAt: Date | null;
  cancelledBy: string | null;
}

export interface DayOffRequestProps {
  id: string;
  orgId: string;
  memberId: string;
  status: DayOffStatus;
  days: DayOffDate[];
  requestedBy: string;
  requestedAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  /** Optimistic lock: every save checks and bumps it. */
  version: number;
}

/** A line of the member's activity log (`member_activity`). */
export interface DayOffActivity {
  orgId: string;
  memberId: string;
  kind: 'days_off_set' | 'days_off_cancelled';
  actorId: string;
  dates: string[];
  at: Date;
}

const rule = (code: string, message: string) => new RuleViolationError(code, message);

/** Who sets or approves days off for a member: the Owner for anyone, an Admin for Operators. */
export const mayManage = (actor: Pick<Person, 'role'>, member: Pick<Person, 'role'>) =>
  actor.role === 'owner' || (actor.role === 'admin' && member.role === 'operator');

/**
 * Whole days off (product.md → Team and scheduling). Anyone asks for their own; a request is
 * approved at once when whoever makes it could approve it (the Owner's own; anyone's set by the
 * Owner; Operators' set by an Admin), otherwise it waits and is approved or declined as a whole.
 * Cancelling withdraws a pending request, or removes an approved one's upcoming days (past days
 * stay). Whether the member has jobs those days is the use case's check (bookings own jobs).
 */
export class DayOffRequest extends AggregateRoot {
  #activity: DayOffActivity[] = [];

  private constructor(private props: DayOffRequestProps) {
    super();
  }

  static create(input: { id: string; orgId: string; by: Person; member: Person; dates: readonly string[]; today: string; now: Date }): DayOffRequest {
    const self = input.by.userId === input.member.userId;
    const manages = mayManage(input.by, input.member);
    if (!self && !manages) throw new ForbiddenError('Only the Owner, or an Admin for Operators, sets days off for someone else');
    const last = addDays(input.today, DAYS_OFF_AHEAD_DAYS);
    const dates = [...new Set(input.dates)].sort();
    if (dates.length === 0 || dates.some((d) => d < input.today || d > last)) {
      throw rule('DATE_OUT_OF_RANGE', `Days off go from today up to ${DAYS_OFF_AHEAD_DAYS} days ahead`);
    }
    const request = new DayOffRequest({
      id: input.id,
      orgId: input.orgId,
      memberId: input.member.memberId,
      status: 'pending',
      days: dates.map((date) => ({ date, cancelledAt: null, cancelledBy: null })),
      requestedBy: input.by.userId,
      requestedAt: input.now,
      decidedBy: null,
      decidedAt: null,
      version: 0,
    });
    if (manages) request.approve(input.by.userId, input.now);
    else request.raise({ type: 'DayOffRequested', occurredAt: input.now, payload: { ...request.facts(dates), requestedBy: input.by.userId } } satisfies DayOffRequested);
    return request;
  }

  static restore(props: DayOffRequestProps): DayOffRequest {
    return new DayOffRequest({ ...props, days: props.days.map((d) => ({ ...d })) });
  }

  snapshot(): DayOffRequestProps {
    return { ...this.props, days: this.props.days.map((d) => ({ ...d })) };
  }

  get id() { return this.props.id; }
  get memberId() { return this.props.memberId; }
  get status() { return this.props.status; }

  /** Days that count as leave: approved and not cancelled. */
  leaveDates(): string[] {
    return this.props.status === 'approved' ? this.openDates() : [];
  }

  /** Dates still held (not cancelled): the ones a jobs check must look at. */
  openDates(): string[] {
    return this.props.days.filter((d) => d.cancelledAt === null).map((d) => d.date);
  }

  pullActivity(): DayOffActivity[] {
    const lines = this.#activity;
    this.#activity = [];
    return lines;
  }

  decide(decision: 'approve' | 'decline', by: Person, member: Person, now: Date): void {
    if (by.userId === member.userId || !mayManage(by, member)) throw new ForbiddenError('Only the Owner, or an Admin for Operators, decides days off');
    if (this.props.status !== 'pending') throw rule('NOT_PENDING', 'This request was already decided or withdrawn');
    if (decision === 'approve') {
      this.approve(by.userId, now);
      return;
    }
    const dates = this.openDates();
    this.close('declined', by.userId, now);
    this.props.decidedBy = by.userId;
    this.props.decidedAt = now;
    this.raise({ type: 'DayOffDeclined', occurredAt: now, payload: { ...this.facts(dates), by: by.userId } } satisfies DayOffDeclined);
  }

  cancel(by: Person, member: Person, now: Date, today: string): void {
    if (by.userId !== member.userId && !mayManage(by, member)) throw new ForbiddenError('Only the member, or whoever may approve their days off, cancels them');
    if (this.props.status === 'pending') {
      const dates = this.openDates();
      this.close('withdrawn', by.userId, now);
      this.raise({ type: 'DaysOffCancelled', occurredAt: now, payload: { ...this.facts(dates), by: by.userId } } satisfies DaysOffCancelled);
      return;
    }
    if (this.props.status !== 'approved') throw rule('REQUEST_CLOSED', 'This request was declined or withdrawn');
    const upcoming = this.props.days.filter((d) => d.cancelledAt === null && d.date >= today);
    if (upcoming.length === 0) throw rule('NOTHING_UPCOMING', 'These days off are all in the past');
    for (const d of upcoming) Object.assign(d, { cancelledAt: now, cancelledBy: by.userId });
    const dates = upcoming.map((d) => d.date);
    this.raise({ type: 'DaysOffCancelled', occurredAt: now, payload: { ...this.facts(dates), by: by.userId } } satisfies DaysOffCancelled);
    this.#activity.push({ orgId: this.props.orgId, memberId: this.props.memberId, kind: 'days_off_cancelled', actorId: by.userId, dates, at: now });
  }

  private approve(by: string, now: Date): void {
    const dates = this.openDates();
    this.props.status = 'approved';
    this.props.decidedBy = by;
    this.props.decidedAt = now;
    this.raise({ type: 'DaysOffSet', occurredAt: now, payload: { ...this.facts(dates), by } } satisfies DaysOffSet);
    this.#activity.push({ orgId: this.props.orgId, memberId: this.props.memberId, kind: 'days_off_set', actorId: by, dates, at: now });
  }

  /** Declined or withdrawn: its dates free up (they can be asked for again). */
  private close(status: 'declined' | 'withdrawn', by: string, now: Date): void {
    this.props.status = status;
    for (const d of this.props.days) if (d.cancelledAt === null) Object.assign(d, { cancelledAt: now, cancelledBy: by });
  }

  private facts(dates: string[]): Facts {
    return { orgId: this.props.orgId, requestId: this.props.id, memberId: this.props.memberId, dates };
  }
}
