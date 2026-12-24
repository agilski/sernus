import { describe, expect, it } from 'vitest';
import { BookingSubscribeRequest, BookingUpdate, BookingUpdatesQuery, SocketAck, SocketCommand, SocketEvent, SocketEventPayload, rooms } from './socket-events.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const UPDATE = '0190a000-0000-7000-8000-0000000000c1';

describe('socket events', () => {
  it('names the rooms, including a private one per session', () => {
    expect(rooms.booking(ID)).toBe(`booking:${ID}`);
    expect(rooms.session(ID)).toBe(`session:${ID}`);
  });

  it('a booking update carries its own id for catching up; a new booking has no from', () => {
    expect(BookingUpdate.parse({ id: UPDATE, bookingId: ID, from: null, to: 'pending', at: '2026-12-14T03:00:00.000Z' })).toMatchObject({ from: null });
    expect(() => BookingUpdate.parse({ bookingId: ID, from: 'pending', to: 'booked', at: '2026-12-14T03:00:00.000Z' })).toThrow();
    expect(SocketEvent.BookingStatusChanged).toBe('booking.status_changed');
  });

  it('subscribing to a booking names it, and the answer is ok or an error code', () => {
    expect(SocketCommand.SubscribeBooking).toBe('booking.subscribe');
    expect(() => BookingSubscribeRequest.parse({ bookingId: 'nope' })).toThrow();
    expect(SocketAck.parse({ ok: true })).toEqual({ ok: true });
    expect(SocketAck.parse({ ok: false, error: { code: 'NOT_FOUND' } })).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('the updates feed takes the last update id seen, or a cursor to go on', () => {
    expect(BookingUpdatesQuery.parse({ after: UPDATE })).toEqual({ after: UPDATE, limit: 100 });
    expect(BookingUpdatesQuery.parse({ cursor: 'abc', limit: '5' })).toEqual({ cursor: 'abc', limit: 5 });
    expect(() => BookingUpdatesQuery.parse({})).toThrow();
    expect(() => BookingUpdatesQuery.parse({ after: UPDATE, cursor: 'abc' })).toThrow();
  });

  it('every server event names the schema of what it carries', () => {
    expect(Object.keys(SocketEventPayload).sort()).toEqual(Object.values(SocketEvent).sort());
    const update = { id: UPDATE, bookingId: ID, from: null, to: 'pending', at: '2026-12-14T03:00:00.000Z' };
    expect(SocketEventPayload[SocketEvent.BookingStatusChanged].parse(update)).toEqual(update);
    expect(SocketEventPayload[SocketEvent.TrackingStopped].safeParse(update).success).toBe(false);
  });
});
