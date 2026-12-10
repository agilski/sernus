import type { UserKind } from '@sernus/contracts';
import { AggregateRoot, UnauthorizedError } from '../../../shared/domain/index.js';

/** A session ends 30 days after its last refresh (decisions.md, 2026-12-10). */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;

export type SessionEndReason =
  | 'log_out'
  | 'log_out_all'
  | 'token_reuse'
  | 'password_reset'
  | 'password_changed'
  | 'phone_changed'
  | 'account_deleted';

export interface SessionProps {
  id: string;
  userId: string;
  kind: UserKind;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  endedAt: Date | null;
  endReason: SessionEndReason | null;
}

/** One refresh token of a session; only its sha256 is stored. Each is used once, then replaced. */
export interface RefreshTokenProps {
  id: string;
  sessionId: string;
  tokenHash: string;
  createdAt: Date;
  usedAt: Date | null;
}

const sessionEnded = () => new UnauthorizedError('SESSION_ENDED', 'Log in again');

/**
 * A logged-in device. Its refresh token is replaced on every refresh; a token presented a
 * second time means someone copied it, so the whole session ends (both copies stop working).
 */
export class Session extends AggregateRoot {
  private constructor(private state: SessionProps) {
    super();
  }

  static start(input: { id: string; userId: string; kind: UserKind; now: Date }): Session {
    return new Session({
      id: input.id,
      userId: input.userId,
      kind: input.kind,
      createdAt: input.now,
      lastUsedAt: input.now,
      expiresAt: new Date(input.now.getTime() + SESSION_TTL_MS),
      endedAt: null,
      endReason: null,
    });
  }

  static restore(props: SessionProps): Session {
    return new Session({ ...props });
  }

  get id(): string {
    return this.state.id;
  }

  get userId(): string {
    return this.state.userId;
  }

  get kind(): UserKind {
    return this.state.kind;
  }

  props(): SessionProps {
    return { ...this.state };
  }

  /** Throws SESSION_ENDED unless the session can still be used at `now`. */
  assertActive(now: Date): void {
    if (this.state.endedAt || now >= this.state.expiresAt) throw sessionEnded();
  }

  /**
   * Throws SESSION_ENDED unless `token` is this session's current token and the session is
   * active. A token used before ends the session first (save it so the end sticks).
   */
  assertHolds(token: RefreshTokenProps, now: Date): void {
    this.assertActive(now);
    if (token.usedAt) {
      this.end('token_reuse', now);
      throw sessionEnded();
    }
  }

  /**
   * Uses up `token` and slides the 30 days. Returns the used token to save. A token used before
   * ends the session and throws SESSION_ENDED (save the session first so the end sticks).
   */
  refresh(token: RefreshTokenProps, now: Date): RefreshTokenProps {
    this.assertHolds(token, now);
    this.state = { ...this.state, lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_TTL_MS) };
    return { ...token, usedAt: now };
  }

  end(reason: SessionEndReason, now: Date): void {
    if (this.state.endedAt) return;
    this.state = { ...this.state, endedAt: now, endReason: reason };
  }
}
