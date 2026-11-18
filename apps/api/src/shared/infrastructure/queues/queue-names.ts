/** BullMQ queues. The api enqueues; the worker (src/worker.ts) processes. */
export const QueueName = {
  /** Delayed per-booking jobs: 24h auto-cancel (jobId = booking id), reminders. */
  BookingTimers: 'booking-timers',
  /** Push and in-app notification delivery. */
  Notifications: 'notifications',
  /** Publishes rows from outbox_events. */
  Outbox: 'outbox',
  /** Periodic sweeps: stale Pending bookings, location retention. */
  Housekeeping: 'housekeeping',
} as const;

export type QueueName = (typeof QueueName)[keyof typeof QueueName];
