import { describe, expect, it } from 'vitest';
import {
  CustomerNotThereRequest,
  customerNotThereOpensAt,
  NoShowCode,
  runningLateAt,
  TechnicianDidntComeRequest,
  technicianDidntComeOpensAt,
} from './index.js';
import { BookingCancellation, CancellationView, JobEnding } from './booking-reads.js';
import { SocketEvent, TrackingRunningLatePayload } from './socket-events.js';
import { TrackingView } from './tracking.js';

const at = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+07:00`);
const ID = '0193f5d0-0000-7000-8000-000000000001';

describe('no-shows and lateness (8.3)', () => {
  it('Customer not there opens 30 minutes after the later of arriving and the start', () => {
    expect(customerNotThereOpensAt(at('09:40'), at('10:00'))).toEqual(at('10:30'));
    expect(customerNotThereOpensAt(at('10:10'), at('10:00'))).toEqual(at('10:40'));
  });

  it('Technician didn\'t come opens 1 hour after the start', () => {
    expect(technicianDidntComeOpensAt(at('10:00'))).toEqual(at('11:00'));
  });

  it('Running late is 30 minutes past the later of the first ETA and the start', () => {
    expect(runningLateAt(at('09:20'), at('10:00'))).toEqual(at('10:30'));
    expect(runningLateAt(at('10:15'), at('10:00'))).toEqual(at('10:45'));
  });

  it('requests: the version seen, and for Customer not there a photo', () => {
    expect(CustomerNotThereRequest.parse({ version: 2, mediaId: ID })).toEqual({ version: 2, mediaId: ID });
    expect(CustomerNotThereRequest.safeParse({ version: 2 }).success).toBe(false);
    expect(TechnicianDidntComeRequest.parse({ version: 1 })).toEqual({ version: 1 });
    expect(TechnicianDidntComeRequest.safeParse({ version: 1, extra: 1 }).success).toBe(false);
  });

  it('the two no-shows are cancellations and job endings of their own', () => {
    expect(NoShowCode.options).toEqual(['customer_not_there', 'technician_didnt_come']);
    for (const code of NoShowCode.options) {
      expect(BookingCancellation.parse(code)).toBe(code);
      expect(JobEnding.parse(code)).toBe(code);
    }
  });

  it('a cancellation carries the Customer not there photo (null for every other kind), for both sides to open', () => {
    const view = { kind: 'customer_not_there', at: '2026-12-20T03:40:00.000Z', by: { kind: 'member', name: 'Rudi', role: 'operator' }, reasonCode: null, reason: null, photoMediaId: ID };
    expect(CancellationView.parse(view)).toEqual(view);
    expect(CancellationView.safeParse({ ...view, photoMediaId: undefined }).success).toBe(false);
  });

  it('the tracking view says when the operator arrived, when the no-show opens and whether they are running late', () => {
    const view = {
      bookingId: ID,
      status: 'active',
      startedAt: '2026-12-20T02:00:00.000Z',
      endedAt: null,
      lastPoint: null,
      distanceMeters: null,
      etaAt: null,
      stale: false,
      travelledMeters: null,
      arrivedAt: '2026-12-20T02:40:00.000Z',
      customerNotThereFrom: '2026-12-20T03:30:00.000Z',
      lateAt: '2026-12-20T03:30:00.000Z',
      runningLate: false,
    };
    expect(TrackingView.parse(view)).toEqual(view);
    expect(SocketEvent.TrackingRunningLate).toBe('tracking.running_late');
    expect(TrackingRunningLatePayload.parse({ bookingId: ID, lateAt: view.lateAt })).toEqual({ bookingId: ID, lateAt: view.lateAt });
  });
});
