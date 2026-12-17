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
  /** The devices of these accounts whose session is still active (not ended, not expired at `now`). */
  devicesOf(userIds: readonly string[], now: Date): Promise<PushDevice[]>;
  /** Removes these tokens wherever they are (FCM said they are no longer valid). */
  removeTokens(tokens: readonly string[]): Promise<void>;
}

export interface PushDevice {
  userId: string;
  sessionId: string;
  token: string;
  platform: PushPlatform;
  /** A provider staff account (else a customer). */
  staff: boolean;
}

export const PUSH_TOKEN_REPOSITORY = Symbol('PushTokenRepository');
