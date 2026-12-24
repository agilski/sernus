import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import type { QueryClient } from '@tanstack/react-query';
import type { PersistQueryClientOptions, Persister } from '@tanstack/react-query-persist-client';
import { createEncryptedStorage } from './encrypted-storage.js';
import type { Cipher, KeyValue, SecureKeyValue } from './storage.js';

/**
 * Writes made without signal wait as paused TanStack Query mutations ("Waiting for connection") and
 * go out when the phone is back online, after a restart too: they are saved encrypted on the phone
 * (owner decided 2026-12-24). Only waiting writes are saved, never loaded screens. Each write carries
 * the idempotency key made when the person acted, so a replay is applied once. Register each write
 * with `queryClient.setMutationDefaults(key, { mutationFn })`, so a restarted app knows how to send it.
 *
 * The outbox belongs to the signed-in session: nothing is saved or restored while no one is signed in
 * (what is found then is deleted), signing in starts with it empty and signing out empties it before
 * the tokens go, so one account's writes are never sent under the next account.
 */

export const OUTBOX_KEY = 'sernus.outbox';
/** Waiting writes older than this are dropped at start. */
export const OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface OutboxOptions {
  storage: KeyValue;
  secure: SecureKeyValue;
  cipher: Cipher;
  /** The session's tokens (the token store): the outbox only lives while there are some. */
  session: { read(): unknown };
  /** How often it saves while things change (default 1 s). */
  throttleTime?: number;
}

export interface Outbox {
  /** For `PersistQueryClientProvider` (add `onSuccess: () => queryClient.resumePausedMutations()`). */
  persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> & { maxAge: number; persister: Persister };
  /** Deletes the outbox's key, so anything still saved can't be opened. */
  forgetKey(): Promise<void>;
}

export function createOutbox({ storage, secure, cipher, session, throttleTime }: OutboxOptions): Outbox {
  const sealed = createEncryptedStorage({ storage, secure, cipher, keyName: 'sernus.outbox-key' });
  const saved = createAsyncStoragePersister({
    storage: sealed,
    key: OUTBOX_KEY,
    ...(throttleTime === undefined ? {} : { throttleTime }),
  });
  const signedIn = async () => (await session.read()) != null;
  const persister: Persister = {
    persistClient: async (client) => ((await signedIn()) ? saved.persistClient(client) : saved.removeClient()),
    async restoreClient() {
      if (await signedIn()) return saved.restoreClient();
      await saved.removeClient();
      return undefined;
    },
    removeClient: () => saved.removeClient(),
  };
  return {
    forgetKey: () => sealed.forgetKey(),
    persistOptions: {
      persister,
      maxAge: OUTBOX_MAX_AGE_MS,
      dehydrateOptions: {
        shouldDehydrateQuery: () => false,
        shouldDehydrateMutation: (mutation) => mutation.state.isPaused,
      },
    },
  };
}

/** Writes not sent yet (waiting for signal, or on their way): the sign-out warning's number. */
export const unsentWrites = (queryClient: QueryClient): number =>
  queryClient.getMutationCache().getAll().filter((m) => m.state.isPaused || m.state.status === 'pending').length;

/**
 * Drops every unsent write, in memory and on the phone (sign-in, sign-out, session ended). The key
 * goes too, so a copy the phone failed to delete can't be opened; it fails only if that fails.
 */
export async function discardUnsentWrites(queryClient: QueryClient, outbox: Outbox): Promise<void> {
  queryClient.getMutationCache().clear();
  await Promise.resolve(outbox.persistOptions.persister.removeClient()).catch(() => {});
  await outbox.forgetKey();
}
