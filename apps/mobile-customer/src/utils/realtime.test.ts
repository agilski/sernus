import { SocketEvent, type TrackingView } from '@sernus/contracts';
import { QueryClient } from '@tanstack/react-query';

import { bookingKeys, chatKeys, notificationKeys, trackingKeys } from './query-keys';
import { api } from './api';
import { createAppRealtime, realtimeHandlers } from './realtime';
import { aChatMessage, aMessagePage, fromSiti, THREAD_ID } from './test-chat';
import { fakeRealtime } from './test-realtime';

const BOOKING = '0190a000-0000-7000-8000-0000000000d1';
const trip = { bookingId: BOOKING, status: 'active', lastPoint: null, stale: true } as unknown as TrackingView;

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  qc.setQueryData(bookingKeys.detail(BOOKING), { id: BOOKING });
  qc.setQueryData(bookingKeys.active, null);
  qc.setQueryData(trackingKeys.detail(BOOKING), trip);
});
afterEach(() => qc.clear());
const stale = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated;

describe('realtimeHandlers', () => {
  it('a status change reloads every booking screen and the trip', () => {
    realtimeHandlers(qc).onBookingUpdate({ id: 'u1', bookingId: BOOKING, from: 'booked', to: 'on_the_way', at: '2026-11-14T03:00:00.000Z' });
    expect(stale(bookingKeys.detail(BOOKING))).toBe(true);
    expect(stale(bookingKeys.active)).toBe(true);
    expect(stale(trackingKeys.detail(BOOKING))).toBe(true);
  });

  it('a resync reloads every booking screen', () => {
    realtimeHandlers(qc).onResync();
    expect(stale(bookingKeys.detail(BOOKING))).toBe(true);
  });

  it('a notification reloads the bell and every booking screen (a refund sent changes no status)', () => {
    qc.setQueryData(bookingKeys.refund(BOOKING), { status: 'due' });
    realtimeHandlers(qc).onNotification();
    expect(stale(bookingKeys.refund(BOOKING))).toBe(true);
    expect(stale(bookingKeys.detail(BOOKING))).toBe(true);
  });

  it('a live point moves the trip without a reload', () => {
    realtimeHandlers(qc).onLocation({ bookingId: BOOKING, lat: -6.2, lng: 106.9, accuracy: null, recordedAt: '2026-11-14T03:06:00.000Z', distanceMeters: 900, etaAt: '2026-11-14T03:10:00.000Z' });
    expect(qc.getQueryData<TrackingView>(trackingKeys.detail(BOOKING))).toMatchObject({ distanceMeters: 900, stale: false, lastPoint: { lat: -6.2 } });
    expect(stale(trackingKeys.detail(BOOKING))).toBe(false);
  });

  it('running late and a stopped trip reload the trip and the booking', () => {
    realtimeHandlers(qc).onRunningLate({ bookingId: BOOKING, lateAt: '2026-11-14T04:00:00.000Z' });
    expect(stale(trackingKeys.detail(BOOKING))).toBe(true);
    expect(stale(bookingKeys.detail(BOOKING))).toBe(false);

    realtimeHandlers(qc).onStopped({ bookingId: BOOKING, status: 'on_progress' });
    expect(stale(bookingKeys.detail(BOOKING))).toBe(true);
  });
});

describe('createAppRealtime', () => {
  it('routes the trip events to the cache', () => {
    createAppRealtime(qc);
    fakeRealtime.emit(SocketEvent.LocationUpdated, { bookingId: BOOKING, lat: -6.2, lng: 106.9, accuracy: null, recordedAt: '2026-11-14T03:06:00.000Z', distanceMeters: 900, etaAt: '2026-11-14T03:10:00.000Z' });
    expect(qc.getQueryData<TrackingView>(trackingKeys.detail(BOOKING))).toMatchObject({ distanceMeters: 900 });

    fakeRealtime.emit(SocketEvent.TrackingRunningLate, { bookingId: BOOKING, lateAt: '2026-11-14T04:00:00.000Z' });
    expect(stale(trackingKeys.detail(BOOKING))).toBe(true);
    expect(stale(bookingKeys.detail(BOOKING))).toBe(false);

    fakeRealtime.emit(SocketEvent.TrackingStopped, { bookingId: BOOKING, status: 'on_progress' });
    expect(stale(bookingKeys.detail(BOOKING))).toBe(true);
  });

  it('refreshes the session when the socket is refused', async () => {
    const refresh = jest.spyOn(api, 'refreshSession').mockResolvedValue(true as never);
    createAppRealtime(qc);
    await fakeRealtime.options?.onUnauthenticated?.();
    expect(refresh).toHaveBeenCalled();
    refresh.mockRestore();
  });
});

describe('chat events (15.6)', () => {
  const seedThread = () => {
    const first = fromSiti();
    qc.setQueryData(chatKeys.messages(THREAD_ID), { pages: [aMessagePage([first])], pageParams: [undefined] });
    qc.setQueryData(chatKeys.list, { pages: [], pageParams: [] });
    qc.setQueryData(chatKeys.unread, { threads: 0 });
    qc.setQueryData(chatKeys.thread(THREAD_ID), { id: THREAD_ID });
    return first;
  };
  const ids = () => qc.getQueryData<{ pages: { items: { id: string }[] }[] }>(chatKeys.messages(THREAD_ID))?.pages[0]?.items.map((m) => m.id);

  it('a new message joins its open thread and refreshes the list and the tab dot', () => {
    const first = seedThread();
    const next = fromSiti({ body: 'See you soon' });
    createAppRealtime(qc);
    fakeRealtime.emit(SocketEvent.MessageSent, next);
    expect(ids()).toEqual([first.id, next.id]);
    expect(stale(chatKeys.list)).toBe(true);
    expect(stale(chatKeys.unread)).toBe(true);
    expect(stale(chatKeys.thread(THREAD_ID))).toBe(false);
  });

  it('an operator joining or leaving also refreshes the thread header', () => {
    seedThread();
    realtimeHandlers(qc).onMessage(aChatMessage({ kind: 'status', sender: null, body: null, status: { event: 'operator_joined', bookingId: '0190a000-0000-7000-8000-0000000000d1', to: null, actorKind: null, name: 'Rudi Alamsyah' } }));
    expect(stale(chatKeys.thread(THREAD_ID))).toBe(true);
  });

  it('a resync reloads the chats too', () => {
    seedThread();
    realtimeHandlers(qc).onResync();
    expect(stale(chatKeys.messages(THREAD_ID))).toBe(true);
  });
});

describe('notification events (15.7)', () => {
  it('a new line refreshes the bell, the tab dots and the list', () => {
    qc.setQueryData(notificationKeys.summary, { bellCount: 0, dots: {} });
    qc.setQueryData(notificationKeys.list, { pages: [], pageParams: [] });
    createAppRealtime(qc);
    fakeRealtime.emit(SocketEvent.NotificationCreated, { id: '0190a000-0000-7000-8000-0000000000f1', kind: 'update', category: 'booking' });
    expect(stale(notificationKeys.summary)).toBe(true);
    expect(stale(notificationKeys.list)).toBe(true);
  });
});
