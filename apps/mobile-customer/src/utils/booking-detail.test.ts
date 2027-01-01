import { aBookingDetail } from './test-bookings';
import { detailActions, detailState, hoursAndMinutes, stoppedAt } from './booking-detail';

// The booking starts Fri 14 Nov 2026, 10:30 in Jakarta (03:30 UTC).
const START = Date.parse('2026-11-14T03:30:00.000Z');
const H = 3_600_000;
const at = (offsetHours: number) => START + offsetHours * H;

const request = (status: 'pending' | 'declined' | 'expired' | 'withdrawn') => ({
  id: '0190a000-0000-7000-8000-0000000000c9',
  status,
  startsAt: '2026-11-17T06:00:00.000Z',
  endsAt: '2026-11-17T07:00:00.000Z',
  allDay: false,
  requestedAt: '2026-11-12T10:00:00.000Z',
  answerBy: '2026-11-14T02:30:00.000Z',
  decidedAt: status === 'pending' ? null : '2026-11-13T10:00:00.000Z',
  reason: null,
});

describe('which state the detail shows', () => {
  it('follows the status', () => {
    expect(detailState(aBookingDetail({ status: 'pending' }), at(-24))).toBe('pending');
    expect(detailState(aBookingDetail({ status: 'booked' }), at(-24))).toBe('booked');
    expect(detailState(aBookingDetail({ status: 'on_the_way' }), at(0))).toBe('onTheWay');
    expect(detailState(aBookingDetail({ status: 'on_progress' }), at(0))).toBe('onProgress');
    expect(detailState(aBookingDetail({ status: 'finished' }), at(1))).toBe('finished');
    expect(detailState(aBookingDetail({ status: 'completed' }), at(3))).toBe('completed');
    expect(detailState(aBookingDetail({ status: 'cancelled' }), at(3))).toBe('cancelled');
  });

  it('locks a Booked booking from 2 hours before the start', () => {
    const booked = aBookingDetail({ status: 'booked' });
    expect(detailState(booked, at(-2) - 1)).toBe('booked');
    expect(detailState(booked, at(-2))).toBe('bookedLocked');
  });

  it('offers Technician didn’t come from 1 hour after the start while still Booked', () => {
    const booked = aBookingDetail({ status: 'booked' });
    expect(detailState(booked, at(1) - 1)).toBe('bookedLocked');
    expect(detailState(booked, at(1))).toBe('technicianLate');
  });

  it('shows the reschedule request: waiting, expired, then declined (until the lock)', () => {
    expect(detailState(aBookingDetail({ status: 'booked', reschedule: request('pending') }), at(-24))).toBe('rescheduleRequested');
    expect(detailState(aBookingDetail({ status: 'booked', reschedule: request('expired') }), at(-1))).toBe('rescheduleExpired');
    expect(detailState(aBookingDetail({ status: 'booked', reschedule: request('declined') }), at(-24))).toBe('rescheduleDeclined');
    expect(detailState(aBookingDetail({ status: 'booked', reschedule: request('declined') }), at(-1))).toBe('bookedLocked');
    expect(detailState(aBookingDetail({ status: 'booked', reschedule: request('withdrawn') }), at(-24))).toBe('booked');
  });
});

describe('the footer', () => {
  it('Pending: Cancel booking and Message; Cancel locks 2 hours before', () => {
    const b = aBookingDetail({ status: 'pending' });
    expect(detailActions('pending', b, at(-3))).toEqual([
      { key: 'cancel', enabled: true },
      { key: 'message', enabled: true },
    ]);
    expect(detailActions('pending', b, at(-2))[0]).toEqual({ key: 'cancel', enabled: false });
  });

  it('Booked: Cancel then Reschedule (main action on the right); locked they grey and Message joins', () => {
    const b = aBookingDetail({ status: 'booked' });
    expect(detailActions('booked', b, at(-24)).map((a) => a.key)).toEqual(['cancel', 'reschedule']);
    expect(detailActions('bookedLocked', b, at(-1))).toEqual([
      { key: 'reschedule', enabled: false },
      { key: 'cancel', enabled: false },
      { key: 'message', enabled: true },
    ]);
  });

  it('each other state has its own buttons', () => {
    const b = aBookingDetail();
    const keys = (s: Parameters<typeof detailActions>[0]) => detailActions(s, b, at(0)).map((a) => a.key);
    expect(keys('rescheduleRequested')).toEqual(['chatProvider']);
    expect(keys('rescheduleDeclined')).toEqual(['askAgain', 'cancel']);
    expect(keys('rescheduleExpired')).toEqual(['reschedule', 'cancel', 'message']);
    expect(keys('technicianLate')).toEqual(['message', 'technicianDidntCome']);
    expect(keys('onTheWay')).toEqual(['message']);
    expect(keys('onProgress')).toEqual(['message']);
    expect(keys('finished')).toEqual(['message']);
    expect(keys('completed')).toEqual(['bookAgain', 'review']);
    expect(keys('cancelled')).toEqual(['findAnother', 'bookAgain']);
  });
});

describe('times and steps', () => {
  it('splits a wait into whole hours and minutes, rounding up to the minute', () => {
    expect(hoursAndMinutes(23 * H)).toEqual({ hours: 23, minutes: 0 });
    expect(hoursAndMinutes(1.5 * H - 30_000)).toEqual({ hours: 1, minutes: 30 });
    expect(hoursAndMinutes(-5)).toEqual({ hours: 0, minutes: 0 });
  });

  it('says where a cancelled booking stopped: the last step it reached', () => {
    const timeline = [
      { status: 'pending' as const, at: '2026-11-12T12:05:00.000Z', by: null },
      { status: 'booked' as const, at: '2026-11-12T13:10:00.000Z', by: null },
      { status: 'on_the_way' as const, at: null, by: null },
    ];
    expect(stoppedAt(timeline)).toEqual({ step: 2, status: 'booked' });
    expect(stoppedAt([])).toEqual({ step: 1, status: 'pending' });
  });
});
