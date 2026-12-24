import {
  BookingUpdate,
  SocketAck,
  SocketCommand,
  SocketEvent,
  SocketEventPayload,
  type BookingUpdatesPage,
  type SocketEventName,
  type SocketEventPayloads,
} from '@sernus/contracts';
import { io, type ManagerOptions, type SocketOptions } from 'socket.io-client';

/**
 * The apps' socket (the API's `/socket.io`, architecture → Real-time). One per signed-in app:
 * - logs in with the access token at every (re)connect, and on a refusal asks the app to refresh it;
 * - hands booking status changes to the app once each, from the socket or from the updates feed;
 * - after a reconnect, watches the app's bookings again and fetches every update after the last one
 *   it saw (`GET /bookings/updates` or `/provider/bookings/updates`, page by page), so a dropped
 *   socket loses nothing; when the feed can't fill the gap, the app reloads its screens;
 * - checks every payload against its contract and drops one that doesn't match.
 * Chat and notifications have no feed: the app refetches them in `onReconnect`.
 */

type MaybePromise<T> = T | Promise<T>;

export type UpdatesQuery = { after: string } | { cursor: string };

export interface RealtimeOptions {
  /** The API's base URL. */
  url: string;
  getAccessToken: () => MaybePromise<string | null | undefined>;
  /** One page of the booking updates feed, shaped as the generated client answers: `(query) => api.GET('/bookings/updates', { params: { query } })`. */
  fetchUpdates: (query: UpdatesQuery) => Promise<{ data?: BookingUpdatesPage; error?: unknown }>;
  /** A booking status change, each one once. */
  onBookingUpdate: (update: BookingUpdate) => void;
  /** The socket is back after a drop: refetch what has no feed (chat, notifications). */
  onReconnect?: () => void;
  /** Updates may have been missed and the feed can't say which: reload the booking screens. */
  onResync?: () => void;
  /** The server refused the token: refresh it and answer true to connect again, false to stay closed (signed out). */
  onUnauthenticated?: () => MaybePromise<boolean>;
  /** For tests; WebSocket only by default (no long-polling, so no sticky sessions across API instances). */
  socketOptions?: Partial<ManagerOptions & SocketOptions>;
}

/** Refusals in a row before it stops trying (the token keeps failing even after a refresh). */
export const MAX_REFUSALS = 3;
const SEEN_KEPT = 500;
const ACK_TIMEOUT_MS = 10_000;

export function createRealtime(options: RealtimeOptions) {
  const socket = io(options.url, {
    autoConnect: false,
    transports: ['websocket'],
    ...options.socketOptions,
    auth: (send) => {
      Promise.resolve()
        .then(options.getAccessToken)
        .then(
          (token) => send(token ? { token } : {}),
          () => send({}),
        );
    },
  });

  const watched = new Set<string>();
  const seen = new Set<string>();
  let lastId: string | null = null;
  let connectedBefore = false;
  let refusals = 0;
  let closed = true;
  let catchingUp = false;

  const deliver = (update: BookingUpdate) => {
    if (seen.has(update.id)) return;
    seen.add(update.id);
    if (seen.size > SEEN_KEPT) seen.delete(seen.values().next().value as string);
    // Ids are UUIDv7: in time order as strings.
    if (lastId === null || update.id > lastId) lastId = update.id;
    options.onBookingUpdate(update);
  };

  const command = async (name: string, bookingId: string): Promise<SocketAck> => {
    try {
      const parsed = SocketAck.safeParse(await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(name, { bookingId }));
      return parsed.success ? parsed.data : { ok: false, error: { code: 'BAD_ACK' } };
    } catch {
      return { ok: false, error: { code: 'TIMEOUT' } };
    }
  };

  const subscribe = async (bookingId: string): Promise<SocketAck> => {
    const ack = await command(SocketCommand.SubscribeBooking, bookingId);
    // Not theirs (any more): stop asking. A timeout keeps it, to try on the next connect.
    if (!ack.ok && ack.error.code !== 'TIMEOUT') watched.delete(bookingId);
    return ack;
  };

  const catchUp = async () => {
    if (catchingUp || lastId === null) return;
    catchingUp = true;
    try {
      let query: UpdatesQuery = { after: lastId };
      for (;;) {
        const { data, error } = await options.fetchUpdates(query);
        if (!data || error) {
          // Too old, or no longer theirs: the screens reload and new updates start a fresh trail.
          lastId = null;
          options.onResync?.();
          return;
        }
        data.items.forEach(deliver);
        if (!data.nextCursor) return;
        query = { cursor: data.nextCursor };
      }
    } catch {
      // Offline again: the screens refetch, and the next connect tries the feed from the same id.
      options.onResync?.();
    } finally {
      catchingUp = false;
    }
  };

  socket.on(SocketEvent.BookingStatusChanged, (raw: unknown) => {
    const parsed = BookingUpdate.safeParse(raw);
    if (parsed.success) deliver(parsed.data);
  });

  socket.on('connect', () => {
    refusals = 0;
    for (const bookingId of watched) void subscribe(bookingId);
    if (connectedBefore) options.onReconnect?.();
    connectedBefore = true;
    void catchUp();
  });

  socket.on('connect_error', (error: Error & { data?: { code?: unknown } }) => {
    const code = error.data?.code;
    // A network error: Socket.IO tries again by itself. A refusal it doesn't retry.
    if (code === undefined) return;
    if (code !== 'UNAUTHENTICATED' || ++refusals >= MAX_REFUSALS || !options.onUnauthenticated) return;
    void Promise.resolve()
      .then(options.onUnauthenticated)
      .catch(() => false)
      .then((retry) => {
        if (retry && !closed) socket.connect();
      });
  });

  socket.on('disconnect', (reason) => {
    // The server dropped it (session ended, team changed): connect again, which logs in afresh.
    if (reason === 'io server disconnect' && !closed) socket.connect();
  });

  return {
    /** Open (sign-in, app in the foreground). */
    connect() {
      closed = false;
      refusals = 0;
      socket.connect();
    },
    /** Close (sign-out, app in the background, so pushes reach it). */
    disconnect() {
      closed = true;
      socket.disconnect();
    },
    get connected() {
      return socket.connected;
    },
    /** Listen to a server event; its payload is checked against the contract. Returns the unsubscribe. */
    on<E extends SocketEventName>(event: E, handler: (payload: SocketEventPayloads[E]) => void) {
      const listener = (raw: unknown) => {
        const parsed = SocketEventPayload[event].safeParse(raw);
        if (parsed.success) handler(parsed.data as SocketEventPayloads[E]);
      };
      socket.on(event as string, listener);
      return () => void socket.off(event as string, listener);
    },
    /** Follow one booking's live events (tracking, its status) until unwatched; kept across reconnects. Null while offline (it subscribes on connect). */
    async watchBooking(bookingId: string): Promise<SocketAck | null> {
      watched.add(bookingId);
      return socket.connected ? subscribe(bookingId) : null;
    },
    async unwatchBooking(bookingId: string): Promise<void> {
      watched.delete(bookingId);
      if (socket.connected) await command(SocketCommand.UnsubscribeBooking, bookingId);
    },
  };
}

export type Realtime = ReturnType<typeof createRealtime>;
