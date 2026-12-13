import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';

/** Why someone got the job: with the confirm, a reassign, or a removed member's job moving on. */
export type AssignReason = 'confirmed' | 'reassigned' | 'member_removed' | 'rescheduled';
export type AssignmentEndReason = 'reassigned' | 'member_removed' | 'booking_ended';

export interface AssignmentProps {
  id: string;
  orgId: string;
  bookingId: string;
  /** The provider member (provider_members.id) doing the job. */
  memberId: string;
  /** Operator for standard bookings; the person in charge (PIC) of quote jobs comes with Phase 7. */
  kind: 'operator' | 'pic';
  /** The user (Owner or Admin) who assigned it. */
  assignedBy: string;
  assignedAt: Date;
  endedAt: Date | null;
  endReason: AssignmentEndReason | null;
}

/** Ids and codes only: the activity log and notifications look up names themselves. */
export type OperatorAssigned = DomainEvent<
  'OperatorAssigned',
  { orgId: string; bookingId: string; assignmentId: string; memberId: string; previousMemberId: string | null; assignedBy: string; reason: AssignReason }
>;

export interface HandOver {
  id: string;
  orgId: string;
  bookingId: string;
  memberId: string;
  by: string;
  reason: AssignReason;
  now: Date;
}

/**
 * Who does a booking's job (one active operator per booking; the history stays). Whether the
 * member is free then is scheduling's check (SlotHolds.assign), made in the same transaction.
 */
export class Assignment extends AggregateRoot {
  private constructor(private props: AssignmentProps) {
    super();
  }

  /** Gives the job to `memberId`, ending whoever had it (`current`): SAME_OPERATOR if that's them. */
  static handOver(current: Assignment | null, input: HandOver): { assignment: Assignment; ended: Assignment | null } {
    const { id, orgId, bookingId, memberId, by, reason, now } = input;
    const previousMemberId = current?.props.memberId ?? null;
    if (previousMemberId === memberId) throw new RuleViolationError('SAME_OPERATOR', 'This member already has the job');
    current?.end(reason === 'member_removed' ? 'member_removed' : 'reassigned', now);
    const assignment = new Assignment({ id, orgId, bookingId, memberId, kind: 'operator', assignedBy: by, assignedAt: now, endedAt: null, endReason: null });
    assignment.raise({ type: 'OperatorAssigned', occurredAt: now, payload: { orgId, bookingId, assignmentId: id, memberId, previousMemberId, assignedBy: by, reason } } satisfies OperatorAssigned);
    return { assignment, ended: current };
  }

  static restore(props: AssignmentProps): Assignment {
    return new Assignment({ ...props });
  }

  snapshot(): AssignmentProps {
    return { ...this.props };
  }

  /** Ends it; false (nothing changes) when it ended already. */
  end(reason: AssignmentEndReason, now: Date): boolean {
    if (this.props.endedAt) return false;
    this.props.endedAt = now;
    this.props.endReason = reason;
    return true;
  }
}
