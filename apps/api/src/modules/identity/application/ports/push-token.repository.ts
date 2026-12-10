import type { PushPlatform } from '@sernus/contracts';

export interface PushTokenRegistration {
  id: string;
  userId: string;
  sessionId: string;
  token: string;
  platform: PushPlatform;
  now: Date;
}

/** Push tokens, one per logged-in device (identity.push_tokens). Ending a session removes its token. */
export interface PushTokenRepository {
  /** Sets the session's token; the same token on another session (another account on the device) is removed there. */
  register(registration: PushTokenRegistration): Promise<void>;
  removeForSession(sessionId: string): Promise<void>;
}

export const PUSH_TOKEN_REPOSITORY = Symbol('PushTokenRepository');
