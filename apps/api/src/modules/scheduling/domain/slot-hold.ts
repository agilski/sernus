import type { SlotReleaseReason } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';

/** A booking's time with nobody assigned yet: it takes one member who takes jobs. */
export interface Hold {
  holdId: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

export type SlotHeld = DomainEvent<'SlotHeld', { orgId: string; holdId: string; bookingId: string; start: string; end: string; allDay: boolean }>;
export type SlotReleased = DomainEvent<'SlotReleased', { orgId: string; holdId: string; bookingId: string; reason: SlotReleaseReason }>;

export interface SlotHoldProps {
  id: string;
  orgId: string;
  bookingId: string;
  start: Date;
  end: Date;
  allDay: boolean;
  /** The member it is assigned to (that member's job); null until assigned, when it takes any one member. */
  memberId: string | null;
  heldAt: Date;
  releasedAt: Date | null;
  releaseReason: SlotReleaseReason | null;
}

/**
 * A booking's slot, taken when the customer submits (Pending included) and kept until the booking
 * is declined, cancelled or auto-cancelled (product.md → Booking rules). One active hold per booking.
 */
export class SlotHold extends AggregateRoot {
  private constructor(private props: SlotHoldProps) {
    super();
  }

  static place(input: { id: string; orgId: string; bookingId: string; start: Date; end: Date; allDay: boolean; now: Date }): SlotHold {
    const { id, orgId, bookingId, start, end, allDay, now } = input;
    const hold = new SlotHold({ id, orgId, bookingId, start, end, allDay, memberId: null, heldAt: now, releasedAt: null, releaseReason: null });
    hold.raise({ type: 'SlotHeld', occurredAt: now, payload: { orgId, holdId: id, bookingId, start: start.toISOString(), end: end.toISOString(), allDay } } satisfies SlotHeld);
    return hold;
  }

  static restore(props: SlotHoldProps): SlotHold {
    return new SlotHold({ ...props });
  }

  snapshot(): SlotHoldProps {
    return { ...this.props };
  }

  /** Pins the hold to a member (checked by SlotHolds under the business's lock); returns who had it. */
  assignTo(memberId: string): string | null {
    if (this.props.releasedAt) throw new Error('A released hold can’t be assigned');
    const previous = this.props.memberId;
    this.props.memberId = memberId;
    return previous;
  }

  /** Moves the hold to a new time (a reschedule, checked by SlotHolds under the lock), optionally to another member. */
  moveTo(span: { start: Date; end: Date; allDay: boolean }, memberId: string | null): void {
    if (this.props.releasedAt) throw new Error('A released hold can’t move');
    Object.assign(this.props, { start: span.start, end: span.end, allDay: span.allDay, memberId });
  }

  /** Reopens the slot; false (nothing changes) when it was released already. */
  release(reason: SlotReleaseReason, now: Date): boolean {
    if (this.props.releasedAt) return false;
    this.props.releasedAt = now;
    this.props.releaseReason = reason;
    const { orgId, id: holdId, bookingId } = this.props;
    this.raise({ type: 'SlotReleased', occurredAt: now, payload: { orgId, holdId, bookingId, reason } } satisfies SlotReleased);
    return true;
  }
}
