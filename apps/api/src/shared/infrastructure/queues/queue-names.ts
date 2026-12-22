/** BullMQ queues. The api enqueues; the worker (src/worker.ts) processes. */
export const QueueName = {
  /** Delayed per-booking jobs: auto-cancel (1h before the start; quotes 6h before; jobId = booking id), reminders. */
  BookingTimers: 'booking-timers',
  /** Delayed per-payment jobs: the customer's and the provider's stuck-payment reminders (9.3). */
  PaymentTimers: 'payment-timers',
  /** Delayed per-refund-request jobs: the provider's reminders and the missed date (13.1). */
  SupportTimers: 'support-timers',
  /** Push and in-app notification delivery. */
  Notifications: 'notifications',
  /** Publishes rows from outbox_events. */
  Outbox: 'outbox',
  /** Periodic sweeps: stale Pending bookings, location retention. */
  Housekeeping: 'housekeeping',
} as const;

export type QueueName = (typeof QueueName)[keyof typeof QueueName];
