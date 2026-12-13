/** The timed jobs of a booking (BullMQ in the worker): a Pending booking's, and a reschedule request's expiry. */
export type BookingTimerKind = 'auto-cancel' | 'reminder' | 'reschedule-expiry';

export interface BookingTimerQueue {
  /**
   * Runs the job at `at` (now when past). Adding the same job again changes nothing. `ref`: a
   * reminder's booking start (it does nothing once the time changed), an expiry's request id.
   */
  add(kind: BookingTimerKind, bookingId: string, at: Date, ref?: string): Promise<void>;
  /** Removes the booking's job of this kind (the auto-cancel once answered); none there is fine. */
  remove(kind: 'auto-cancel', bookingId: string): Promise<void>;
}
export const BOOKING_TIMER_QUEUE = Symbol('BookingTimerQueue');
