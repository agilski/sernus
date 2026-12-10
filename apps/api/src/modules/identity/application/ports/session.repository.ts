import type { RefreshTokenProps, Session, SessionEndReason } from '../../domain/session.js';

/** Sessions and their refresh tokens (identity schema). */
export interface SessionRepository {
  /** The session a refresh token belongs to, with that token; null for an unknown token. */
  findByRefreshToken(tokenHash: string): Promise<{ session: Session; token: RefreshTokenProps } | null>;
  /** The session with this id, ended or not; null when there is none. Read on every authenticated request. */
  findById(id: string): Promise<Session | null>;
  /** Saves a new session with its first refresh token. */
  start(session: Session, token: RefreshTokenProps): Promise<void>;
  /**
   * Marks `used` used, saves the session and adds `next`, in one transaction. Throws ConflictError
   * when `used` was used meanwhile (two refreshes at once): only one of them gets a new token.
   * Throws UnauthorizedError SESSION_ENDED, saving nothing, when the session ended meanwhile.
   */
  rotate(session: Session, used: RefreshTokenProps, next: RefreshTokenProps): Promise<void>;
  /**
   * Saves that the session ended (and removes its push token); a session already ended keeps its
   * first end, and an active one is never written back.
   */
  save(session: Session): Promise<void>;
  /** Ends every session of the user that hasn't ended yet. An ended session's push token is removed. */
  endAllForUser(userId: string, reason: SessionEndReason, now: Date): Promise<void>;
  /** Ends every other session of the user (after a password or phone change); `keepSessionId` stays logged in. */
  endOthers(userId: string, keepSessionId: string, reason: SessionEndReason, now: Date): Promise<void>;
}

export const SESSION_REPOSITORY = Symbol('SessionRepository');
