/** The timed jobs of a booking (BullMQ in the worker): a Pending booking's, a reschedule request's expiry, a Booked one's appointment reminder, a sent quote's expiry (ref: its revision). */
export type BookingTimerKind = 'auto-cancel' | 'reminder' | 'reschedule-expiry' | 'appointment' | 'quote-expiry' | 'deposit-expiry' | 'deposit-reminder' | 'pic-reminder';

export interface BookingTimerQueue {
  /**
   * Runs the job at `at` (now when past). Adding the same job again changes nothing. `ref`: a
   * reminder's or appointment reminder's booking start (it does nothing once the time changed), an expiry's request id.
   */
  add(kind: BookingTimerKind, bookingId: string, at: Date, ref?: string): Promise<void>;
  /** Removes the booking's job of this kind (the auto-cancel once answered); none there is fine. */
  remove(kind: 'auto-cancel', bookingId: string): Promise<void>;
}
export const BOOKING_TIMER_QUEUE = Symbol('BookingTimerQueue');
