import { createTokenStore } from '@sernus/mobile-core';
import { secureStore } from '@sernus/mobile-core/expo';

/** The signed-in tokens, in Secure Store only. */
export const tokens = createTokenStore(secureStore);

const listeners = new Set<() => void>();

/** The API client's "session ended" signal, for AuthProvider (which shows sign-in). */
export const sessionEnded = {
  emit: () => listeners.forEach((listener) => listener()),
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
