import type { SessionStore, SessionTokens } from '@sernus/api-client';
import type { SecureKeyValue } from './storage.js';

const KEY = 'sernus.session';

/**
 * The access and refresh tokens, together under one Secure Store key, and nowhere else. Read once,
 * then kept in memory, since every request asks for them.
 */
export function createTokenStore(secure: SecureKeyValue): SessionStore {
  let cached: SessionTokens | null | undefined;

  return {
    async read() {
      if (cached !== undefined) return cached;
      const raw = await secure.getItem(KEY);
      try {
        const parsed = raw ? (JSON.parse(raw) as Partial<SessionTokens>) : null;
        cached = parsed?.accessToken && parsed.refreshToken ? { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken } : null;
      } catch {
        cached = null;
      }
      return cached;
    },
    async write(tokens) {
      cached = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
      await secure.setItem(KEY, JSON.stringify(cached));
    },
    async clear() {
      cached = null;
      await secure.deleteItem(KEY);
    },
  };
}
