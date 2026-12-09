import { jobsForEvent } from './outbox-jobs.js';

const row = {
  id: '01936a7e-0000-7000-8000-000000000001',
  type: 'BookingStatusChanged',
  payload: { bookingId: 'b-1', from: 'pending', to: 'booked' },
  occurredAt: new Date('2026-12-09T03:00:00.000Z'),
  requestId: 'req-1',
};

describe('jobsForEvent', () => {
  it('makes one job per subscribed handler, with a stable job id', () => {
    const jobs = jobsForEvent(row, ['notifications.booking-status', 'booking.schedule-reminders']);
    expect(jobs.map((job) => job.opts.jobId)).toEqual([
      '01936a7e-0000-7000-8000-000000000001_notifications.booking-status',
      '01936a7e-0000-7000-8000-000000000001_booking.schedule-reminders',
    ]);
  });

  it('carries the event and the request id of the request that raised it', () => {
    const [job] = jobsForEvent(row, ['notifications.booking-status']);
    expect(job?.name).toBe('BookingStatusChanged');
    expect(job?.data).toEqual({
      eventId: row.id,
      type: 'BookingStatusChanged',
      handler: 'notifications.booking-status',
      payload: row.payload,
      occurredAt: '2026-12-09T03:00:00.000Z',
      _ctx: { requestId: 'req-1' },
    });
  });

  it('retries a failing handler with exponential backoff', () => {
    const [job] = jobsForEvent(row, ['x']);
    expect(job?.opts).toMatchObject({ attempts: 5, backoff: { type: 'exponential', delay: 1000 } });
  });

  it('makes no jobs when nobody listens', () => {
    expect(jobsForEvent(row, [])).toEqual([]);
  });

  it('leaves the request id out for events raised outside a request', () => {
    const [job] = jobsForEvent({ ...row, requestId: null }, ['x']);
    expect(job?.data._ctx).toEqual({});
  });
});
