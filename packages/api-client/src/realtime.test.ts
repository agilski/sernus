import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SocketCommand, SocketEvent, type BookingUpdate, type BookingUpdatesPage } from '@sernus/contracts';
import { Server, type Socket } from 'socket.io';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRealtime, type Realtime, type RealtimeOptions, type UpdatesQuery } from './realtime.js';

const BOOKING = '01890000-0000-7000-8000-0000000000b1';
const OTHER = '01890000-0000-7000-8000-0000000000b2';
const id = (n: number) => `01890000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const update = (n: number): BookingUpdate => ({ id: id(n), bookingId: BOOKING, from: 'pending', to: 'booked', at: '2026-12-24T03:00:00.000Z' });
const page = (items: BookingUpdate[], nextCursor: string | null = null) => ({ data: { items, nextCursor } satisfies BookingUpdatesPage });

let io: Server;
let url: string;
let accepted: Set<string>;
let seenTokens: unknown[];
let subscribed: string[];
let unsubscribed: string[];
let onServerConnection: (socket: Socket) => void;
let realtime: Realtime | undefined;

beforeEach(async () => {
  const http = createServer();
  io = new Server(http);
  accepted = new Set(['good']);
  seenTokens = [];
  subscribed = [];
  unsubscribed = [];
  onServerConnection = () => {};
  io.use((socket, next) => {
    const token = (socket.handshake.auth as { token?: unknown }).token;
    seenTokens.push(token);
    if (typeof token === 'string' && accepted.has(token)) return next();
    next(Object.assign(new Error('UNAUTHENTICATED'), { data: { code: 'UNAUTHENTICATED' } }));
  });
  io.on('connection', (socket) => {
    socket.on(SocketCommand.SubscribeBooking, (body: { bookingId: string }, ack: (a: unknown) => void) => {
      subscribed.push(body.bookingId);
      ack(body.bookingId === OTHER || body.bookingId === BOOKING ? { ok: true } : { ok: false, error: { code: 'NOT_FOUND' } });
    });
    socket.on(SocketCommand.UnsubscribeBooking, (body: { bookingId: string }, ack: (a: unknown) => void) => {
      unsubscribed.push(body.bookingId);
      ack({ ok: true });
    });
    onServerConnection(socket);
  });
  await new Promise<void>((resolve) => http.listen(0, resolve));
  url = `http://localhost:${(http.address() as AddressInfo).port}`;
});

afterEach(async () => {
  realtime?.disconnect();
  realtime = undefined;
  await io.close();
});

function start(options: Partial<RealtimeOptions> = {}) {
  const fetchUpdates = vi.fn<RealtimeOptions['fetchUpdates']>(async () => page([]));
  const onBookingUpdate = vi.fn<RealtimeOptions['onBookingUpdate']>();
  const onReconnect = vi.fn();
  const onResync = vi.fn();
  realtime = createRealtime({
    url,
    getAccessToken: () => 'good',
    fetchUpdates,
    onBookingUpdate,
    onReconnect,
    onResync,
    socketOptions: { reconnectionDelay: 10, reconnectionDelayMax: 20 },
    ...options,
  });
  realtime.connect();
  return { realtime, fetchUpdates: (options.fetchUpdates as typeof fetchUpdates) ?? fetchUpdates, onBookingUpdate, onReconnect, onResync };
}

const connected = () => vi.waitFor(() => expect(realtime?.connected).toBe(true));
const dropConnection = () => {
  for (const socket of io.sockets.sockets.values()) socket.conn.close();
};
const deliveredIds = (fn: ReturnType<typeof start>['onBookingUpdate']) => fn.mock.calls.map(([u]) => u.id);

describe('createRealtime', () => {
  it('connects with the access token and hands booking updates to the app', async () => {
    onServerConnection = (socket) => socket.emit(SocketEvent.BookingStatusChanged, update(1));
    const { onBookingUpdate, fetchUpdates, onReconnect } = start();

    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledWith(update(1)));
    expect(seenTokens).toEqual(['good']);
    expect(fetchUpdates).not.toHaveBeenCalled();
    expect(onReconnect).not.toHaveBeenCalled();
  });

  it('passes other events on typed, and drops one that does not match its contract', async () => {
    onServerConnection = (socket) => {
      socket.emit(SocketEvent.TrackingStopped, { foo: 1 });
      socket.emit(SocketEvent.TrackingStopped, { bookingId: BOOKING, status: 'on_progress' });
    };
    const handler = vi.fn();
    const rt = createRealtime({ url, getAccessToken: () => 'good', fetchUpdates: async () => page([]), onBookingUpdate: () => {} });
    realtime = rt;
    rt.on(SocketEvent.TrackingStopped, (payload) => handler(payload.status));
    rt.connect();

    await vi.waitFor(() => expect(handler).toHaveBeenCalled());
    expect(handler.mock.calls).toEqual([['on_progress']]);
  });

  it('watches a booking, and watches it again when the server drops the socket', async () => {
    const { realtime: rt } = start();
    await connected();

    expect(await rt.watchBooking(BOOKING)).toEqual({ ok: true });
    for (const socket of io.sockets.sockets.values()) socket.disconnect(true);

    await vi.waitFor(() => expect(subscribed).toEqual([BOOKING, BOOKING]));
  });

  it('forgets a booking it may not watch', async () => {
    const { realtime: rt } = start();
    await connected();
    const stranger = '01890000-0000-7000-8000-0000000000ff';

    expect(await rt.watchBooking(stranger)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    dropConnection();
    await vi.waitFor(() => expect(seenTokens).toHaveLength(2));
    await connected();
    await rt.watchBooking(OTHER);

    expect(subscribed).toEqual([stranger, OTHER]);
  });

  it('stops watching a booking when told', async () => {
    const { realtime: rt } = start();
    await connected();
    await rt.watchBooking(BOOKING);

    await rt.unwatchBooking(BOOKING);
    dropConnection();
    await vi.waitFor(() => expect(seenTokens).toHaveLength(2));
    await connected();
    await rt.watchBooking(OTHER);

    expect(unsubscribed).toEqual([BOOKING]);
    expect(subscribed).toEqual([BOOKING, OTHER]);
  });

  it('after a dropped connection, fetches what came after the last update it saw, page by page, each update once', async () => {
    onServerConnection = (socket) => {
      if (seenTokens.length === 1) socket.emit(SocketEvent.BookingStatusChanged, update(1));
    };
    const fetchUpdates = vi.fn(async (query: UpdatesQuery) =>
      'after' in query ? page([update(1), update(2)], 'c2') : page([update(3)]),
    );
    const { onBookingUpdate, onReconnect } = start({ fetchUpdates });
    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledTimes(1));

    dropConnection();

    await vi.waitFor(() => expect(deliveredIds(onBookingUpdate)).toEqual([id(1), id(2), id(3)]));
    expect(fetchUpdates.mock.calls).toEqual([[{ after: id(1) }], [{ cursor: 'c2' }]]);
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });

  it('catches up from the newest update it saw, even when they arrived out of order', async () => {
    onServerConnection = (socket) => {
      if (seenTokens.length > 1) return;
      socket.emit(SocketEvent.BookingStatusChanged, update(2));
      socket.emit(SocketEvent.BookingStatusChanged, update(1));
    };
    const { onBookingUpdate, fetchUpdates } = start();
    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledTimes(2));

    dropConnection();

    await vi.waitFor(() => expect(fetchUpdates).toHaveBeenCalledWith({ after: id(2) }));
  });

  it('asks the app to reload when the feed can no longer fill the gap, and stops asking the feed', async () => {
    onServerConnection = (socket) => {
      if (seenTokens.length === 1) socket.emit(SocketEvent.BookingStatusChanged, update(1));
    };
    const fetchUpdates = vi.fn(async () => ({ error: { error: { code: 'UPDATES_UNAVAILABLE', message: 'x' } } }));
    const { onBookingUpdate, onResync, onReconnect } = start({ fetchUpdates });
    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledTimes(1));

    dropConnection();
    await vi.waitFor(() => expect(onResync).toHaveBeenCalledTimes(1));
    dropConnection();
    await vi.waitFor(() => expect(onReconnect).toHaveBeenCalledTimes(2));

    expect(fetchUpdates).toHaveBeenCalledTimes(1);
  });

  it('asks the app to reload when catching up fails, and tries the feed again next time', async () => {
    onServerConnection = (socket) => {
      if (seenTokens.length === 1) socket.emit(SocketEvent.BookingStatusChanged, update(1));
    };
    const fetchUpdates = vi.fn<RealtimeOptions['fetchUpdates']>().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(page([update(2)]));
    const { onBookingUpdate, onResync } = start({ fetchUpdates });
    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledTimes(1));

    dropConnection();
    await vi.waitFor(() => expect(onResync).toHaveBeenCalledTimes(1));
    dropConnection();

    await vi.waitFor(() => expect(deliveredIds(onBookingUpdate)).toEqual([id(1), id(2)]));
    expect(fetchUpdates.mock.calls).toEqual([[{ after: id(1) }], [{ after: id(1) }]]);
  });

  it('refreshes the token when the server refuses it, and connects with the new one', async () => {
    accepted = new Set(['new']);
    let token = 'old';
    const onUnauthenticated = vi.fn(async () => {
      token = 'new';
      return true;
    });
    start({ getAccessToken: () => token, onUnauthenticated });

    await connected();
    expect(seenTokens).toEqual(['old', 'new']);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it('stays disconnected when the token cannot be refreshed', async () => {
    accepted = new Set();
    const onUnauthenticated = vi.fn(async () => false);
    const { realtime: rt } = start({ onUnauthenticated });

    await vi.waitFor(() => expect(onUnauthenticated).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(seenTokens).toHaveLength(1);
    expect(rt.connected).toBe(false);
  });

  it('gives up after three refusals in a row', async () => {
    accepted = new Set();
    const onUnauthenticated = vi.fn(async () => true);
    start({ onUnauthenticated });

    await vi.waitFor(() => expect(seenTokens).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(seenTokens).toHaveLength(3);
  });

  it('stays closed after disconnect() (the app went to the background), and catches up on connect()', async () => {
    onServerConnection = (socket) => {
      if (seenTokens.length === 1) socket.emit(SocketEvent.BookingStatusChanged, update(1));
    };
    const { realtime: rt, onBookingUpdate, fetchUpdates } = start();
    await vi.waitFor(() => expect(onBookingUpdate).toHaveBeenCalledTimes(1));

    rt.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(seenTokens).toHaveLength(1);
    expect(rt.connected).toBe(false);

    rt.connect();
    await vi.waitFor(() => expect(fetchUpdates).toHaveBeenCalledWith({ after: id(1) }));
  });
});

// Type check (tsc -p tsconfig.test.json): the generated client's feeds fit `fetchUpdates` as they are.
export function feedsFit(api: import('./index.js').SernusClient): RealtimeOptions['fetchUpdates'][] {
  return [
    (query) => api.GET('/bookings/updates', { params: { query } }),
    (query) => api.GET('/provider/bookings/updates', { params: { query } }),
  ];
}
