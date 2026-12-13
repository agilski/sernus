import { canTransition, pendingDeadline, type BookingStatus, type BookingType, type CustomerCancelReason, type ProviderMemberRole } from '@sernus/contracts';
import { AggregateRoot, type DomainEvent } from '../../../shared/domain/index.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

/** No cancel (or reschedule) from this long before the start (the lock window). */
const LOCK_MINUTES = 120;
const MAX_REASON = 500;

/**
 * Who asks for a change. The use case resolves it from the auth context: a member's org and role
 * from their membership, `assigned` from dispatch (is this the booking's assigned member).
 */
export type BookingActor =
  | { kind: 'customer'; userId: string }
  | { kind: 'member'; userId: string; orgId: string; role: ProviderMemberRole; assigned: boolean }
  | { kind: 'system' };

type Member = Extract<BookingActor, { kind: 'member' }>;

/** How a booking ended up Cancelled; null for any other status change. */
export type Cancellation = 'declined' | 'by_customer' | 'by_provider' | 'auto_cancelled';

/** Where the job is, as given at Submit (a saved address is copied, so later edits don't move it). */
export interface BookingAddress {
  address: string;
  details: string | null;
  lat: number;
  lng: number;
}

export interface BookingProps {
  id: string;
  referenceNo: string;
  type: BookingType;
  customerId: string;
  orgId: string;
  listingId: string;
  /** Snapshots of the service at Submit: later edits don't change the booking. */
  serviceTitle: string;
  quantity: number;
  unitPrice: number;
  total: number;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  address: BookingAddress;
  notes: string | null;
  photoMediaId: string | null;
  status: BookingStatus;
  /** Rp 5.000 and whether it was waived, as they were at Submit. */
  adminFee: number;
  adminFeeWaived: boolean;
  submittedAt: Date;
  /** The version loaded; the repository saves only if it is still this, then adds one. */
  version: number;
}

export interface NewBooking {
  id: string;
  referenceNo: string;
  customerId: string;
  orgId: string;
  listingId: string;
  serviceTitle: string;
  quantity: number;
  unitPrice: number;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  adminFee: { amount: number; waived: boolean };
  address: { address: string; details?: string | null; lat: number; lng: number };
  notes?: string | null;
  photoMediaId?: string | null;
  now: Date;
}

/** One `booking_status_history` row, written in the same transaction as the change. */
export interface StatusChange {
  from: BookingStatus | null;
  to: BookingStatus;
  actorKind: BookingActor['kind'];
  actorId: string | null;
  actorRole: ProviderMemberRole | null;
  /** Free text: the provider's reason, or the customer's optional note. */
  reason: string | null;
  /** The reason a customer picked when cancelling. */
  reasonCode: CustomerCancelReason | null;
  at: Date;
}

/** A customer picks a reason (an optional note goes with it); the Owner or an Admin writes theirs. */
export type CancelReason = { code: CustomerCancelReason; note?: string | null } | { text: string };

export type BookingCreated = DomainEvent<
  'BookingCreated',
  { bookingId: string; referenceNo: string; type: BookingType; orgId: string; customerId: string; listingId: string; startsAt: string; endsAt: string; allDay: boolean }
>;
/** A still-Pending booking's reminder to the provider to confirm or decline (every 2 hours before the start). */
export type BookingPendingReminder = DomainEvent<'BookingPendingReminder', { bookingId: string; orgId: string; startsAt: string; confirmBy: string }>;
/** The one event for every status change; consumers switch on `to`. */
export type BookingStatusChanged = DomainEvent<
  'BookingStatusChanged',
  {
    bookingId: string;
    referenceNo: string;
    type: BookingType;
    orgId: string;
    customerId: string;
    from: BookingStatus | null;
    to: BookingStatus;
    actorKind: BookingActor['kind'];
    actorId: string | null;
    actorRole: ProviderMemberRole | null;
    /** Ids and codes only: the reason text stays in the history row. */
    cancellation: Cancellation | null;
  }
>;

const invalid = (message: string) => new RuleViolationError('INVALID_BOOKING', message);
const isMoney = (n: number) => Number.isSafeInteger(n) && n >= 0;

export class Booking extends AggregateRoot {
  #history: StatusChange[] = [];

  private constructor(private props: BookingProps) {
    super();
  }

  /** A customer's Book Now: Pending until the provider confirms or declines it. */
  static create(input: NewBooking): Booking {
    const { now, adminFee, address, notes, photoMediaId, ...rest } = input;
    if (!Number.isInteger(rest.quantity) || rest.quantity < 1) throw invalid('Quantity must be a whole number from 1');
    if (!isMoney(rest.unitPrice) || !isMoney(adminFee.amount)) throw invalid('Prices are whole Rupiah, not negative');
    if (rest.endsAt <= rest.startsAt) throw invalid('A booking must end after it starts');
    if (rest.startsAt <= now) throw invalid('A booking must start in the future');
    if (!address.address.trim()) throw invalid('A booking needs an address');
    const booking = new Booking({
      ...rest,
      address: { address: address.address.trim(), details: blankToNull(address.details), lat: address.lat, lng: address.lng },
      notes: blankToNull(notes),
      photoMediaId: photoMediaId ?? null,
      type: 'standard',
      total: rest.unitPrice * rest.quantity,
      status: 'pending',
      adminFee: adminFee.amount,
      adminFeeWaived: adminFee.waived,
      submittedAt: now,
      version: 0,
    });
    const p = booking.props;
    booking.raise({
      type: 'BookingCreated',
      occurredAt: now,
      payload: { bookingId: p.id, referenceNo: p.referenceNo, type: p.type, orgId: p.orgId, customerId: p.customerId, listingId: p.listingId, startsAt: p.startsAt.toISOString(), endsAt: p.endsAt.toISOString(), allDay: p.allDay },
    } satisfies BookingCreated);
    booking.record(null, 'pending', { kind: 'customer', userId: p.customerId }, now, null, null);
    return booking;
  }

  static restore(props: BookingProps): Booking {
    return new Booking({ ...props, address: { ...props.address } });
  }

  snapshot(): BookingProps {
    return { ...this.props, address: { ...this.props.address } };
  }

  /** The history rows of this unit of work (the repository writes them with the change). */
  pullHistory(): StatusChange[] {
    const rows = this.#history;
    this.#history = [];
    return rows;
  }

  /** Pending → Booked by the Owner or an Admin, until the auto-cancel time (1 hour before the start). */
  confirm({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('booked');
    this.requireManager(actor);
    if (now >= pendingDeadline(this.props.startsAt)) throw new RuleViolationError('CONFIRM_TOO_LATE', 'This booking is past its time to confirm');
    this.move('booked', actor, now, null, null);
  }

  /** Pending → Cancelled by the Owner or an Admin, with a reason the customer sees. */
  decline({ actor, now, reason }: { actor: BookingActor; now: Date; reason: string }): void {
    if (this.props.status !== 'pending') throw this.transitionError('cancelled');
    this.requireManager(actor);
    this.move('cancelled', actor, now, required(reason), 'declined');
  }

  /**
   * Pending or Booked → Cancelled, with a reason: by the customer (one they pick), or by the Owner
   * or an Admin once Booked (their own words; a Pending booking is declined). Locked from 2 hours
   * before the start.
   */
  cancel({ actor, now, reason }: { actor: BookingActor; now: Date; reason: CancelReason }): void {
    const { status } = this.props;
    if (status !== 'pending' && status !== 'booked') throw this.transitionError('cancelled');
    let cancellation: Cancellation;
    let text: string | null;
    let reasonCode: CustomerCancelReason | null = null;
    if (actor.kind === 'customer' && actor.userId === this.props.customerId) {
      if (!('code' in reason)) throw reasonRequired();
      cancellation = 'by_customer';
      reasonCode = reason.code;
      text = reason.note?.trim() ? required(reason.note) : null;
    } else if (this.isManager(actor)) {
      if (status === 'pending') throw new RuleViolationError('USE_DECLINE', 'Decline a Pending booking instead');
      if (!('text' in reason)) throw reasonRequired();
      cancellation = 'by_provider';
      text = required(reason.text);
    } else {
      throw new ForbiddenError('Not allowed to cancel this booking');
    }
    if (now.getTime() >= this.props.startsAt.getTime() - LOCK_MINUTES * 60_000) {
      throw new RuleViolationError('BOOKING_LOCKED', 'A booking cannot be cancelled within 2 hours of its start');
    }
    this.move('cancelled', actor, now, text, cancellation, reasonCode);
  }

  /** The auto-cancel job: cancels a still-Pending booking once due; false (and nothing changes) otherwise. */
  autoCancel({ now }: { now: Date }): boolean {
    if (this.props.status !== 'pending' || now < pendingDeadline(this.props.startsAt)) return false;
    this.move('cancelled', { kind: 'system' }, now, null, 'auto_cancelled');
    return true;
  }

  /** A reminder job: asks the provider to answer while still Pending and before the auto-cancel time; false otherwise. */
  remindPending({ now }: { now: Date }): boolean {
    const confirmBy = pendingDeadline(this.props.startsAt);
    if (this.props.status !== 'pending' || now >= confirmBy) return false;
    const p = this.props;
    this.raise({
      type: 'BookingPendingReminder',
      occurredAt: now,
      payload: { bookingId: p.id, orgId: p.orgId, startsAt: p.startsAt.toISOString(), confirmBy: confirmBy.toISOString() },
    } satisfies BookingPendingReminder);
    return true;
  }

  /** Booked → On the way by the assigned member (an Owner may assign themselves). */
  startTrip({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('on_the_way');
    this.requireAssigned(actor);
    this.move('on_the_way', actor, now, null, null);
  }

  /** On the way → On progress by the assigned member. */
  startWork({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('on_progress');
    this.requireAssigned(actor);
    this.move('on_progress', actor, now, null, null);
  }

  /** On progress → Finished by the assigned member, the Owner or an Admin. */
  finish({ actor, now }: { actor: BookingActor; now: Date }): void {
    this.allowed('finished');
    if (!this.isAssigned(actor) && !this.isManager(actor)) throw new ForbiddenError('Not allowed to finish this job');
    this.move('finished', actor, now, null, null);
  }

  /**
   * Finished → Completed once paid: the Owner or an Admin on a transfer or QRIS proof, or the
   * member who did the job on cash (after the customer's "I paid in cash", checked by billing).
   */
  complete({ actor, now, via }: { actor: BookingActor; now: Date; via: 'proof' | 'cash' }): void {
    this.allowed('completed');
    const ok = via === 'proof' ? this.isManager(actor) : this.isAssigned(actor);
    if (!ok) throw new ForbiddenError(via === 'cash' ? 'Only the member who did the job confirms cash' : 'Only the Owner or an Admin confirms a payment proof');
    this.move('completed', actor, now, null, null);
  }

  private allowed(to: BookingStatus) {
    if (!canTransition(this.props.type, this.props.status, to)) throw this.transitionError(to);
  }

  private transitionError(to: BookingStatus) {
    return new RuleViolationError('INVALID_TRANSITION', `A ${this.props.status} booking cannot become ${to}`, { status: this.props.status, to });
  }

  private ownMember(actor: BookingActor): actor is Member {
    return actor.kind === 'member' && actor.orgId === this.props.orgId;
  }

  private isManager(actor: BookingActor): boolean {
    return this.ownMember(actor) && (actor.role === 'owner' || actor.role === 'admin');
  }

  private isAssigned(actor: BookingActor): boolean {
    return this.ownMember(actor) && actor.assigned;
  }

  private requireManager(actor: BookingActor) {
    if (!this.isManager(actor)) throw new ForbiddenError('Only the Owner or an Admin of this business can do this');
  }

  private requireAssigned(actor: BookingActor) {
    if (!this.isAssigned(actor)) throw new ForbiddenError('Only the member assigned to this job can do this');
  }

  private move(to: BookingStatus, actor: BookingActor, now: Date, reason: string | null, cancellation: Cancellation | null, reasonCode: CustomerCancelReason | null = null) {
    const from = this.props.status;
    this.props.status = to;
    this.record(from, to, actor, now, reason, cancellation, reasonCode);
  }

  private record(from: BookingStatus | null, to: BookingStatus, actor: BookingActor, now: Date, reason: string | null, cancellation: Cancellation | null, reasonCode: CustomerCancelReason | null = null) {
    const actorId = actor.kind === 'system' ? null : actor.userId;
    const actorRole = actor.kind === 'member' ? actor.role : null;
    this.#history.push({ from, to, actorKind: actor.kind, actorId, actorRole, reason, reasonCode, at: now });
    const p = this.props;
    this.raise({
      type: 'BookingStatusChanged',
      occurredAt: now,
      payload: { bookingId: p.id, referenceNo: p.referenceNo, type: p.type, orgId: p.orgId, customerId: p.customerId, from, to, actorKind: actor.kind, actorId, actorRole, cancellation },
    } satisfies BookingStatusChanged);
  }
}

const blankToNull = (text: string | null | undefined): string | null => (text?.trim() ? text.trim() : null);

const reasonRequired = () => new RuleViolationError('REASON_REQUIRED', `Give a reason (up to ${MAX_REASON} characters)`);

const required = (reason: string): string => {
  const text = reason.trim();
  if (text.length === 0 || text.length > MAX_REASON) throw reasonRequired();
  return text;
};
