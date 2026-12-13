/** The timed jobs of a Pending booking (BullMQ in the worker). */
export type BookingTimerKind = 'auto-cancel' | 'reminder';

export interface BookingTimerQueue {
  /** Runs the job at `at` (now when past). Adding the same kind, booking and time again changes nothing. */
  add(kind: BookingTimerKind, bookingId: string, at: Date): Promise<void>;
  /** Removes the booking's job of this kind (the auto-cancel once answered); none there is fine. */
  remove(kind: 'auto-cancel', bookingId: string): Promise<void>;
}
export const BOOKING_TIMER_QUEUE = Symbol('BookingTimerQueue');
