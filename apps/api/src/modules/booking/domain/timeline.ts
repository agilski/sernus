import type { BookingStatus, CustomerCancelReason, ProviderMemberRole } from '@sernus/contracts';
import type { BookingActor, Cancellation, StatusChange } from './booking.js';

/** A standard booking's six steps ("Step N of 6"). */
export const STANDARD_STEPS = ['pending', 'booked', 'on_the_way', 'on_progress', 'finished', 'completed'] as const satisfies readonly BookingStatus[];

/** A quote's seven steps ("Step N of 7", C06 and P03); without a deposit the Deposit step is never reached. */
export const QUOTE_STEPS = ['quote_requested', 'quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed'] as const satisfies readonly BookingStatus[];

/** Who did a step, by id (names come from identity). */
export interface StepActorRef {
  kind: BookingActor['kind'];
  id: string | null;
  role: ProviderMemberRole | null;
}

export interface Step {
  status: BookingStatus;
  at: Date | null;
  actor: StepActorRef | null;
}

export interface CancellationRecord {
  kind: Cancellation;
  at: Date;
  actor: StepActorRef;
  reasonCode: CustomerCancelReason | null;
  reason: string | null;
  /** The "Customer not there" photo (8.3); null for every other cancellation. */
  photoMediaId: string | null;
}

const actorOf = (row: StatusChange): StepActorRef => ({ kind: row.actorKind, id: row.actorId, role: row.actorRole });

/**
 * How a booking was cancelled, from its history row: the system auto-cancels, the customer cancels,
 * and staff decline (from Pending) or cancel (from Booked); a no-show (8.3) is its own kind, by its
 * code, and so is a cancel because Sernus suspended the business (13.3). Null for any other change.
 */
export const cancellationOf = (row: StatusChange): CancellationRecord | null => {
  if (row.to !== 'cancelled') return null;
  if (row.reasonCode === 'provider_suspended' || row.reasonCode === 'customer_banned') {
    return { kind: row.reasonCode, at: row.at, actor: actorOf(row), reasonCode: null, reason: null, photoMediaId: null };
  }
  if (row.reasonCode === 'customer_not_there' || row.reasonCode === 'technician_didnt_come') {
    return { kind: row.reasonCode, at: row.at, actor: actorOf(row), reasonCode: null, reason: row.reason, photoMediaId: row.mediaId };
  }
  const kind: Cancellation = row.actorKind === 'system' ? 'auto_cancelled' : row.actorKind === 'customer' ? 'by_customer' : row.from === 'pending' ? 'declined' : 'by_provider';
  return { kind, at: row.at, actor: actorOf(row), reasonCode: row.reasonCode as CustomerCancelReason | null, reason: row.reason, photoMediaId: null };
};

/**
 * The timeline (C03, P01; a quote's seven steps in C06, P03): each step with when and who (the latest time it was reached), the step
 * number of the current status (null once Cancelled), and who cancelled, when and why.
 */
export const timelineOf = (
  status: BookingStatus,
  history: readonly StatusChange[],
  type: 'standard' | 'quote' = 'standard',
): { step: number | null; steps: Step[]; cancellation: CancellationRecord | null } => {
  const order: readonly BookingStatus[] = type === 'quote' ? QUOTE_STEPS : STANDARD_STEPS;
  const latest = new Map<BookingStatus, StatusChange>();
  for (const row of [...history].sort((a, b) => a.at.getTime() - b.at.getTime())) latest.set(row.to, row);
  const steps = order.map((s): Step => {
    const row = latest.get(s);
    return row ? { status: s, at: row.at, actor: actorOf(row) } : { status: s, at: null, actor: null };
  });
  const index = order.indexOf(status);
  const cancelled = latest.get('cancelled');
  return { step: index === -1 ? null : index + 1, steps, cancellation: status === 'cancelled' && cancelled ? cancellationOf(cancelled) : null };
};
