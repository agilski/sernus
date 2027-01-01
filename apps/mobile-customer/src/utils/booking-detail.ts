import type { BookingStatus, CustomerBookingDetail, TimelineStep } from '@sernus/contracts';

const HOUR_MS = 3_600_000;
/** Reschedule and cancel close this long before the start (product.md → Action rules). */
const LOCK_MS = 2 * HOUR_MS;
/** "Technician didn't come" opens this long after the start while still Booked (8.3). */
const LATE_MS = HOUR_MS;

/** What the detail's status banner and footer show (C03 Booking Detail 1 … 7f). */
export type DetailState =
  | 'pending'
  | 'booked'
  | 'bookedLocked'
  | 'rescheduleRequested'
  | 'rescheduleDeclined'
  | 'rescheduleExpired'
  | 'technicianLate'
  | 'onTheWay'
  | 'onProgress'
  | 'finished'
  | 'completed'
  | 'cancelled';

type Detail = Pick<CustomerBookingDetail, 'status' | 'type' | 'startsAt' | 'reschedule'>;

/** The detail's state at `now`: for Booked, the reschedule request and the 2-hour lock decide. */
export function detailState(b: Detail, now: number): DetailState {
  const start = Date.parse(b.startsAt);
  switch (b.status) {
    case 'booked': {
      if (b.type === 'standard' && now >= start + LATE_MS) return 'technicianLate';
      if (b.reschedule?.status === 'pending') return 'rescheduleRequested';
      if (b.reschedule?.status === 'expired') return 'rescheduleExpired';
      if (now >= start - LOCK_MS) return 'bookedLocked';
      return b.reschedule?.status === 'declined' ? 'rescheduleDeclined' : 'booked';
    }
    case 'on_the_way':
      return 'onTheWay';
    case 'on_progress':
      return 'onProgress';
    case 'finished':
      return 'finished';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'pending';
  }
}

export type ActionKey = 'cancel' | 'reschedule' | 'message' | 'chatProvider' | 'askAgain' | 'technicianDidntCome' | 'bookAgain' | 'review' | 'findAnother' | 'pay' | 'uploadProof' | 'viewReport';
export interface DetailAction {
  key: ActionKey;
  enabled: boolean;
}

const on = (key: ActionKey): DetailAction => ({ key, enabled: true });
const off = (key: ActionKey): DetailAction => ({ key, enabled: false });

/** The footer's buttons, in the frames' order. The server still decides; these only grey or hide. */
export function detailActions(state: DetailState, b: Pick<CustomerBookingDetail, 'startsAt'>, now: number): DetailAction[] {
  const locked = now >= Date.parse(b.startsAt) - LOCK_MS;
  switch (state) {
    case 'pending':
      return [{ key: 'cancel', enabled: !locked }, on('message')];
    case 'booked':
      // Main action on the right (button order, 19 Dec 2026).
      return [on('cancel'), on('reschedule')];
    case 'bookedLocked':
    case 'rescheduleExpired':
      return [off('reschedule'), off('cancel'), on('message')];
    case 'rescheduleRequested':
      return [on('chatProvider')];
    case 'rescheduleDeclined':
      return [on('askAgain'), on('cancel')];
    case 'technicianLate':
      // Stacked (2e): Message on top, the red outline action last.
      return [on('message'), on('technicianDidntCome')];
    case 'completed':
      return [on('bookAgain'), on('review')];
    case 'cancelled':
      return [on('findAnother'), on('bookAgain')];
    default:
      return [on('message')];
  }
}

/** A wait as whole hours and minutes, rounded up to the minute ("Starts in 1 hour 30 min"). */
export function hoursAndMinutes(ms: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** "Stopped at step 2 · Booked": the last step a cancelled booking reached. */
export function stoppedAt(timeline: readonly TimelineStep[]): { step: number; status: BookingStatus } {
  const reached = timeline.filter((s) => s.at !== null);
  const last = reached.at(-1);
  return last ? { step: reached.length, status: last.status } : { step: 1, status: 'pending' };
}
