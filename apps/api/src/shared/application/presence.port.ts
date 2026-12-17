/**
 * Which logged-in sessions have a socket open right now (roadmap 10.2: no push to a device whose app
 * is connected). The socket gateway writes it, anyone may ask; entries lapse on their own if an
 * instance dies, because each instance refreshes its sockets every minute.
 */
export interface Presence {
  online(sessionId: string, socketId: string): Promise<void>;
  offline(sessionId: string, socketId: string): Promise<void>;
  /** Keeps these sockets (this instance's live ones) marked connected for another stretch. */
  refresh(sockets: readonly { sessionId: string; socketId: string }[]): Promise<void>;
  /** The sessions among these with at least one live socket. */
  connected(sessionIds: readonly string[]): Promise<Set<string>>;
}

export const PRESENCE = Symbol('Presence');

/** How long a socket counts as connected without a refresh (the gateway refreshes every minute). */
export const PRESENCE_TTL_MS = 150_000;
