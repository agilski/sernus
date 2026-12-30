import type { RealtimeOptions } from '@sernus/api-client/realtime';
import type { SocketEventName, SocketEventPayloads } from '@sernus/contracts';

/**
 * A stand-in for the app's socket in tests (jest-setup mocks `@sernus/api-client/realtime` with it):
 * assert on `connect` / `disconnect` / `watchBooking`, and push a server event with `emit`.
 */
type Handler = (payload: unknown) => void;
const handlers = new Map<string, Set<Handler>>();

export const fakeRealtime = {
  options: null as RealtimeOptions | null,
  connect: jest.fn(),
  disconnect: jest.fn(),
  connected: false,
  watchBooking: jest.fn(async (_bookingId: string) => ({ ok: true as const })),
  unwatchBooking: jest.fn(async (_bookingId: string) => undefined),
  on<E extends SocketEventName>(event: E, handler: (payload: SocketEventPayloads[E]) => void) {
    const set = handlers.get(event) ?? new Set<Handler>();
    set.add(handler as Handler);
    handlers.set(event, set);
    return () => void set.delete(handler as Handler);
  },
  /** A server event, as if it came over the socket. */
  emit<E extends SocketEventName>(event: E, payload: SocketEventPayloads[E]) {
    handlers.get(event)?.forEach((handler) => handler(payload));
  },
  reset() {
    handlers.clear();
    fakeRealtime.options = null;
  },
};

export const realtimeModule = {
  MAX_REFUSALS: 3,
  createRealtime: (options: RealtimeOptions) => {
    fakeRealtime.options = options;
    return fakeRealtime;
  },
};
