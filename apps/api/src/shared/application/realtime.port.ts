/**
 * Live updates to the apps' sockets (roadmap 7.1), from the API or the worker. Sends through Redis
 * to every API instance, so it works wherever the change happened.
 */
export interface Realtime {
  /** Sends `event` to everyone in any of `rooms` (each socket gets it once). */
  emit(rooms: readonly string[], event: string, payload: unknown): void;
  /** Drops the sockets in `room` (but not those also in `except`): the app must connect again. */
  disconnect(room: string, except?: string): void;
}

export const REALTIME = Symbol('Realtime');
